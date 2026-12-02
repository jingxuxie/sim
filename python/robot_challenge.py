"""Instrument grading on a robot bench. Only the simulator may step the motors."""
import json
import session
from tasks import InstrumentTask


def start(name, seed):
    session.reset()
    session.task = InstrumentTask(name, seed=seed, record_images=False)
    session.task.sim.fixtures = False
    if name == 'nikon.objective':
        return session.task.objective + 1


def grade(event):
    t = session.task
    # The bridge reads the state after the 20 ms robot step. It rejects
    # instrument actions, does not integrate again and cannot call a baseline.
    t.step({event: True} if event else {})
    return json.dumps(dict(success=bool(t.success), failure=t.failure, metrics=t.result,
                           events=t.events), default=lambda x:x.tolist(), allow_nan=False)
