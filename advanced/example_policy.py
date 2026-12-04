"""State-feedback example for the default mobile modular.dock task.

Run: python advanced/run.py agent modular.dock example_policy:act --mobile
Uses the known pickup-plate location and measured robot and instrument states.
"""
from math import acos, atan2, cos, hypot, pi, sin


PLATE_X, PLATE_Y = -.324, -.641  # metres in the lab frame
MAST = .78


def _reach(pose, height):
    """Elbow-up Panda IK with vertical fingers straddling the plate centre."""
    x, y, yaw = pose
    # Link 0 is mounted 40 mm ahead of the chassis axle.
    dx = PLATE_X - x - .04 * cos(yaw)
    dy = PLATE_Y - y - .04 * sin(yaw)
    heading = atan2(dy, dx)
    # With joints 3 and 5 at zero, the shoulder, elbow and wrist are
    # planar. Account for the wrist offset and the flange-to-pad distance.
    r = hypot(dx, dy) - .088
    z = height - MAST - .333 + .2104
    a, b = hypot(.316, .0825), hypot(.384, .0825)
    bend = acos((r*r + z*z - a*a - b*b) / (2*a*b))
    shoulder = atan2(r, z) - atan2(b*sin(bend), a + b*cos(bend)) - atan2(.0825, .316)
    elbow = -(bend + atan2(.0825, .316) + atan2(.0825, .384))
    return [heading-yaw, shoulder, 0., elbow, 0., shoulder-elbow, heading-pi/4, .009]


def act(obs):
    if obs['mode'] != 'mobile' or obs['task'] != 'modular.dock':
        raise ValueError('This example uses modular.dock --mobile with the default bases.')

    pose = obs['drive']['right']['pose']
    if not obs['arrived']:
        # Drive straight toward the front of the work zone and ease to a stop.
        speed = max(0., min(.24, 1.7 * (-1.245 - pose[1])))
        return {'drive': {'right': [speed, 0., MAST]}}

    x, y, z = obs['arms']['right']['tcp']
    height = 1.12
    # Hover, press with both finger pads, then lift clear when the approach
    # interlock holds the head. lab.dock is measured in mm and is passive.
    if hypot(x-PLATE_X, y-PLATE_Y) < .002 and 'lab.dock' not in obs['blocked']:
        dz = min(.0015, max(0., .001 * obs['q']['lab.dock']))
        height = max(1.06, min(height, z - dz))

    # Only the tip's powered XYZ stages can be commanded directly.
    motors = {n: target for n, (target, _) in obs['target'].items() if n.startswith('lab.tip_')}
    return {'drive': {'right': [0., 0., MAST]}, 'arms': {'right': _reach(pose, height)},
            'motors': motors}
