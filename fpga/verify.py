"""Check the packaged bench through Gymnasium and deliberately challenge its grader."""

import argparse
import json
from contextlib import contextmanager
from pathlib import Path

import numpy as np
from gymnasium.utils.env_checker import check_env

import simenv
from simenv.plugins import catalog_for, load_callable
from simenv.training import evaluate


@contextmanager
def unplug(env, names):
    """Re-seat each fixed connector after testing a one-millimetre displacement."""
    model = env.unwrapped.model
    ids = [model.site(name).id for name in names]
    original = model.site_pos[ids].copy()
    try:
        model.site_pos[ids, 0] += 0.001
        yield
    finally:
        model.site_pos[ids] = original


def run_case(env, policy, mode, seed=0):
    obs, info = env.reset(seed=seed)
    for _ in range(env.unwrapped.horizon):
        action = policy(obs)
        if mode == 'timeout' or mode == 'pulse_too_long' and obs[8] > 0:
            action[:] = 0
        elif mode == 'pulse_too_short' and obs[8] > 0:
            action[2] = 1
        elif mode == 'repeated_pulse' and obs[6] and obs[12] == 0:
            # Attempt a second strobe before reaching the clearance height.
            action[2] = -0.25
        elif mode == 'overdrive' and obs[2] > 0:
            action[2] = -1
        elif mode == 'off_target_contact':
            # Move one key spacing from SW2 to the wrong switch while safely above the board.
            wrong = env.unwrapped.keys[2] - env.unwrapped.keys[1]
            obs = obs.copy()
            obs[:3] += wrong * 1000
            action = policy(obs)
        elif mode == 'incorrect_channel' and obs[7] == 1:
            action[3:] = np.roll(action[3:], 1)
        elif mode == 'ambiguous_report' and obs[7] == 1:
            action[3:] = 1
        obs, _, terminated, truncated, info = env.step(action)
        if not env.observation_space.contains(obs):
            raise AssertionError((mode, obs))
        if terminated or truncated:
            if truncated:
                assert not info['is_success'] and info['failure'] is None
                return 'timeout', info
            return info['failure'] or 'success', info
    raise AssertionError(f'No outcome for {mode}')


def verify(pack, episodes):
    catalog = catalog_for([pack])
    results = {'policies': {}, 'challenges': {}, 'traces': {}}
    for name in ('button_led', 'capture', 'sequence', 'find_open'):
        task = 'fpga.' + name
        policy_id = task + '.reference'
        result = evaluate(task, plugins=[pack], policy=policy_id, episodes=episodes, seed=10000)
        assert result['success_rate'] == 1, result
        results['policies'][task] = result
        with simenv.make(task, plugins=[pack], robot='fpga.xyz', room='fpga.room') as env:
            check_env(env.unwrapped, skip_render_check=True)
            record = catalog['policies'][policy_id]
            policy = load_callable(record)(
                record=record,
                observation_space=env.observation_space,
                action_space=env.action_space,
                rng=np.random.default_rng(0),
            )
            status, info = run_case(env, policy, 'success')
            assert status == 'success' and info['is_success'] and all(info['connected'])
            assert info['powered'] and info['analyzer_online'] and info['leds'] == (0, 0)
            assert 3.0 <= info['peak_force_N'] <= 5.0 and 0.00020 <= info['peak_travel_m'] <= 0.00022
            assert len(info['pulse_ms']) == len(catalog['tasks'][task]['sequence'])
            ch0 = [(t, v) for t, i, v in info['edges'] if i == 0]
            assert [v for _, v in ch0] == [1, 0] * len(info['pulse_ms'])
            widths = [(b[0] - a[0]) * 1000 for a, b in zip(ch0[::2], ch0[1::2], strict=True)]
            np.testing.assert_allclose(widths, info['pulse_ms'], atol=0.0002)
            results['traces'][task] = info
            if name == 'capture':
                for mode in (
                    'timeout',
                    'pulse_too_short',
                    'pulse_too_long',
                    'repeated_pulse',
                    'off_target_contact',
                    'overdrive',
                ):
                    actual, info = run_case(env, policy, mode)
                    results['challenges'][mode] = actual
                    expected = ('excess_force', 'overtravel') if mode == 'overdrive' else (mode,)
                    assert actual in expected and not info['is_success'], (mode, actual, info)
                # A jammed switch should trip the force guard before the travel stop.
                spring = env.unwrapped.model.joint('dut/SW2').stiffness
                nominal = spring.copy()
                try:
                    spring[:] = 10 * nominal
                    actual, info = run_case(env, policy, 'overdrive')
                    assert actual == 'excess_force' and info['peak_force_N'] > 5.3, info
                    results['challenges']['jammed_switch'] = actual
                finally:
                    spring[:] = nominal
                for unplugged in [
                    ('power/micro_b',),
                    ('data/micro_b',),
                    ('loom/tip_CH1',),
                    ('loom/port_CH0',),
                    ('loom/tip_GND0', 'loom/tip_GND1'),
                    ('loom/tip_GND0',),
                ]:
                    with unplug(env, unplugged):
                        actual, info = run_case(env, policy, 'wiring')
                        expected = 'success' if unplugged == ('loom/tip_GND0',) else 'missing_signal'
                        results['challenges'][','.join(unplugged)] = actual
                        assert actual == expected and info['is_success'] == (expected == 'success'), (
                            unplugged,
                            info,
                        )
            if name == 'find_open':
                found = set()
                for seed in range(12):
                    actual, info = run_case(env, policy, 'success', seed)
                    seen = {i for _, i, value in info['edges'] if value and i}
                    assert actual == 'success' and {1, 2, 3} - seen == {info['reported']}
                    found.add(info['reported'])
                    if len(found) == 3:
                        break
                assert found == {1, 2, 3}
                for mode in ('incorrect_channel', 'ambiguous_report'):
                    actual, info = run_case(env, policy, mode)
                    results['challenges'][mode] = actual
                    assert actual == mode and not info['is_success']
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack', type=Path)
    parser.add_argument('--episodes', type=int, default=5)
    args = parser.parse_args()
    print(json.dumps(verify(args.pack, args.episodes), indent=2, allow_nan=False))
