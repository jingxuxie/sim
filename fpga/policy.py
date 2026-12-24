"""Closed-loop XYZ controller for the introductory checks."""

import numpy as np


def build_policy(*, record, observation_space, action_space, rng):
    def act(observation):
        state = observation['state'] if isinstance(observation, dict) else observation
        action = np.zeros(action_space.shape, action_space.dtype)
        if len(action) > 3 and state[7] == 1:
            # Exactly one channel stayed low throughout the three confirmed strobes.
            action[3:] = 1 - state[-3:]
            return action
        delta = state[:3].copy()  # desired key surface minus current Cartesian setpoint, mm
        depth = -delta[2]
        if state[6] or np.linalg.norm(delta[:2]) > 0.02:
            # Leave the key vertically. Wait for clearance before traversing the board.
            if depth < 0.5:
                delta[:2] = 0
            delta[2] += 0.9
        else:
            # The Z servo compresses under load. Ramp the last fraction of a mm slowly.
            delta[2] -= 0.34
            if depth < 0.28:
                delta[2] = max(delta[2], -0.035)
        action[:3] = np.clip(delta / record['increments_mm'], -1, 1)
        return action

    return act
