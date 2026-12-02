"""Instrument grading on a robot bench. Only the simulator may step the motors."""
import json

task = None


def start(name, seed):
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
    task = session.task = InstrumentTask(name, seed=seed, record_images=False)
    task.sim.fixtures = False
    if name == 'nikon.objective':
        return task.objective + 1


def grade(event):
    # The bridge reads the state after the 20 ms robot step. It rejects
    # instrument actions, does not integrate again and cannot call a baseline.
    task.step({event: True} if event else {})
    return json.dumps(dict(success=bool(task.success), failure=task.failure, metrics=task.result,
                           events=task.events), default=lambda x:x.tolist(), allow_nan=False)
