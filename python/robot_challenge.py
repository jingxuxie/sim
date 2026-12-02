"""Instrument grading on a robot bench. Only the simulator may step the motors."""
import json

task = None


def _cypher_task(name, seed):
    # Imported only for instrument rigs (the open bench loads less Python).
    from tasks import InstrumentTask

    class ForceAFM(InstrumentTask):
        def accessible(self):
            q = self.sim.q
            return (q('door_angle') < -1.1 and q('approach_z') < -.00125
                    and q('scanner_latch_angle') > .65 and q('drawer_travel') > .092)

        def event(self, name):
            if name in ('drawer_out', 'chip_lifted', 'chip_on_puck', 'retrieved') and not self.accessible():
                return
            super().event(name)

        def metrics(self, capture=False):
            # WASM checks the force limit every physics substep. Preserve
            # the original two-tip grasp, placement, closure and dwell tests.
            result = self.chip_task.grade(self.sim.latest['force_grade'],
                                          self.sim.contact_info(), capture)
            if self.name == 'afm.access' and not self.accessible():
                result['success'] = False
            return result

    trial = ForceAFM(name, seed=seed)
    trial.spec = dict(trial.spec, seconds=float('inf'))
    return trial


def start(name, seed, force_only=False):
    global task
    if name == 'bench.pick':
        from sim import Simulation
        from bench_pick import Pickup
        task = Pickup(Simulation('bench'))
        task.sim.fixtures = False
        task.reset(seed)
        return
    import session
    from tasks import InstrumentTask
    session.reset()
    task = session.task = (_cypher_task(name, seed) if force_only else
                           InstrumentTask(name, seed=seed, record_images=False))
    task.sim.fixtures = False
    if name == 'nikon.objective':
        return task.objective + 1


def grade(event):
    # The bridge reads the state after the 20 ms robot step. It rejects
    # instrument actions, does not integrate again and cannot call a baseline.
    task.step({event: True} if event else {})
    return json.dumps(dict(success=bool(task.success), failure=task.failure, metrics=task.result,
                           events=task.events), default=lambda x:x.tolist(), allow_nan=False)
