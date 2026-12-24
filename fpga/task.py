"""Contact-driven tests of an intact iCEBreaker and a prewired Logic 8."""

import hashlib
import json
from pathlib import Path
from typing import ClassVar

import mujoco as mj
import numpy as np
from gymnasium import spaces

from simenv.common import PhysicsEnv
from simenv.workspace import assemble

ROOT = Path(__file__).resolve().parent
CONTROL_S = 0.005
PRESS_M = 0.00020
RELEASE_M = 0.00006
CLEARANCE_M = 0.0004
MAX_FORCE_N = 5.3
SWITCHES = ('SW1', 'SW2', 'SW3', 'SW4')


def _truth_table():
    folder = ROOT / 'rtl'
    record = json.loads((folder / 'truth.json').read_text())
    for name, digest in record['sha256'].items():
        if hashlib.sha256((folder / name).read_bytes()).hexdigest() != digest:
            raise ValueError('Regenerate the hardware test vectors with rtl/compile.py')
    return record['ledg_n_and_parity'], record['j23']


def _bench(record, catalog):
    layout = json.loads(Path(catalog['rooms'][record['room']]['layout']).read_text())
    board = next(item for item in layout['instances'] if item['name'] == 'dut')
    if board['asset'] != record['asset'] or board['yaw_deg'] != 0:
        raise ValueError('Calibrate the head for a horizontal, unrotated iCEBreaker')
    layout['instances'].append(dict(board, name='head', asset='fpga.stylus'))
    assets = dict(catalog['assets'])
    assets['fpga.stylus'] = {'id': 'fpga.stylus', 'mjcf': str(ROOT / 'head.xml')}
    return assemble(layout, dict(catalog, assets=assets))


class BoardTest(PhysicsEnv):
    metadata: ClassVar[dict] = {'render_modes': ['rgb_array'], 'render_fps': 200}
    action_names = ('dx', 'dy', 'dz')
    state_names = (
        'key_dx_mm',
        'key_dy_mm',
        'key_dz_mm',
        'tip_dx_mm',
        'tip_dy_mm',
        'tip_dz_mm',
        'lift_requested',
        'progress',
        'high_ms',
        'force_N',
        'led_green',
        'led_red',
        'CH0',
        'CH1',
        'CH2',
        'CH3',
        'time_s',
    )
    control_mode = 'delta'

    def __init__(
        self,
        record,
        catalog,
        *,
        observation_mode='state',
        reward_mode='dense',
        camera='dut/overview',
        control_mode='delta',
        **kwargs,
    ):
        super().__init__(camera=camera, **kwargs)
        if (
            control_mode != 'delta'
            or observation_mode not in ('state', 'rgb')
            or reward_mode not in ('dense', 'sparse')
        ):
            raise ValueError('Choose delta control, state or rgb observations and dense or sparse rewards')
        self.task_id, self.robot, self.room = record['id'], record['robot'], record['room']
        self.observation_mode, self.reward_mode = observation_mode, reward_mode
        self.sequence = tuple(SWITCHES.index(key) for key in record['sequence'])
        self.diagnose = record.get('fault') == 'single_open'
        if self.diagnose:
            self.action_names += ('report_CH1', 'report_CH2', 'report_CH3')
            self.state_names += ('seen_CH1', 'seen_CH2', 'seen_CH3')
        self.min_high, self.max_high = np.array(record['high_ms']) * 0.001
        self.horizon = round(record['seconds'] / CONTROL_S)
        self.increment = np.array(record['increments_mm']) * 0.001
        self.truth, self.wiring = _truth_table()
        self.scene = _bench(record, catalog)
        model = self.model = self.scene.model
        self.data = mj.MjData(model)
        self.camera_names = tuple(model.camera(i).name for i in range(model.ncam))
        if camera not in self.camera_names:
            raise ValueError(f'Choose one of {self.camera_names}')
        self.frames = round(CONTROL_S / model.opt.timestep)
        if not np.isclose(self.frames * model.opt.timestep, CONTROL_S):
            raise ValueError('The timestep must exactly divide the control interval')
        self.cap = [model.geom(f'dut/{key}_cap__Plunger').id for key in SWITCHES]
        self.travel = [model.joint('dut/' + key).qposadr[0] for key in SWITCHES]
        self.tip = model.geom('head/tip').id
        self.head = model.body('head/carriage').id
        self.tcp = model.site('head/tcp').id
        self.head_q = [model.joint(f'head/{axis}').qposadr[0] for axis in 'xyz']
        self.drives = [model.actuator('head/' + axis).id for axis in 'xyz']
        self.limits = model.actuator_ctrlrange[self.drives].T
        self.lamps = [model.geom(f'dut/visual_{ref}__lens').id for ref in ('D4', 'D8')]
        model.geom_matid[self.lamps] = -1
        self.wrench = np.empty(6)
        self.action_space = spaces.Box(-1.0, 1.0, (len(self.action_names),), np.float32)
        # Bounds include the full XYZ travel, a final overload sample and disconnected probes.
        low = [-100] * 6 + [0, 0, 0, 0, 0, 0] + [-1] * 4 + [0]
        high = [100] * 6 + [1, 1, 250, 1000, 1, 1] + [1] * 4 + [record['seconds'] + CONTROL_S]
        if self.diagnose:
            low += [0] * 3
            high += [1] * 3
        state = spaces.Box(np.array(low, np.float32), np.array(high, np.float32))
        self.observation_space = state
        if observation_mode == 'rgb':
            rgb = spaces.Box(0, 255, (self.height, self.width, 3), np.uint8)
            self.observation_space = spaces.Dict(state=state, rgb=rgb)

    def _continuity(self):
        # Compare physical mating sites in the compiled scene, including both ends of each ground.
        def seated(a, b):
            return np.linalg.norm(self.data.site(a).xpos - self.data.site(b).xpos) < 0.0001

        def lead(name):
            pin = self.wiring[name]
            return seated('logic/' + name, 'loom/port_' + name) and seated(
                'loom/tip_' + name, f'dut/J23_{pin}'
            )

        self.powered = bool(seated('power/micro_b', 'dut/P1_usb'))
        self.analyzer_online = bool(seated('data/micro_b', 'logic/usb'))
        grounded = lead('GND0') or lead('GND1')
        return tuple(bool(self.analyzer_online and grounded and lead(f'CH{i}')) for i in range(4))

    @property
    def key(self):
        return self.sequence[min(self.stage, len(self.sequence) - 1)]

    def reset(self, *, seed=None, options=None):
        actual = self._seed(seed, options)
        model, data = self.model, self.data
        mj.mj_resetData(model, data)
        mj.mj_forward(model, data)
        self.connected = self._continuity()
        self.home = data.site_xpos[self.tcp].copy()
        self.keys = np.array([data.site('dut/' + key + '_top').xpos for key in SWITCHES])
        self.stage = self.steps = 0
        self.reported = None
        self.open_channel = int(self.np_random.integers(1, 4)) if self.diagnose else None
        self.seen = [False, False, False]
        self.target = (
            self.keys[self.key]
            - self.home
            + self.np_random.uniform([-0.0005, -0.0005, 0.0012], [0.0005, 0.0005, 0.002])
        )
        data.qpos[self.head_q] = self.target
        data.ctrl[self.drives] = self.target
        mj.mj_forward(model, data)
        self.failure = None
        self.success = self.lift = False
        self.force = self.peak_force = self.high = self.peak_travel = 0.0
        self.rise = None
        self.edges, self.widths = [], []
        self.signals = (0, 0, 0, 0)
        self.pressed = 0
        self._logic(0)
        self._active = True
        return self._observe(), dict(self._info(), seed=actual)

    def _logic(self, mask):
        self.pressed = mask
        green_n, parity = self.truth[mask]
        self.leds = (1 - green_n, parity) if self.powered else (0, 0)
        for lamp, on, color in zip(self.lamps, self.leds, ((0.06, 1, 0.15, 1), (1, 0.05, 0.01, 1))):
            self.model.geom_rgba[lamp] = color if on else (0.68, 0.65, 0.55, 1)
        # Digital-only capture. The pull-down keypad signals are high at 3.3 V.
        levels = (parity, (mask >> 1) & 1, (mask >> 2) & 1, (mask >> 3) & 1)
        # In the diagnostic fixture the analyzer side of one broken lead is biased low.
        # All three inputs therefore look alike at reset. Track only measured edges.
        sampled = []
        for channel, (value, wired) in enumerate(zip(levels, self.connected)):
            if not wired or not self.powered:
                value = -1
            elif channel == self.open_channel:
                value = 0
            sampled.append(value)
        for channel, (old, new) in enumerate(zip(self.signals, sampled)):
            if old != new and new != -1:
                self.edges.append((round(self.data.time, 7), channel, new))
                if channel and new == 1:
                    self.seen[channel - 1] = True
        self.signals = tuple(sampled)

    def _sample(self):
        model, data = self.model, self.data
        key = self.key
        self.force = 0.0
        for i in range(data.ncon):
            a, b = data.contact[i].geom
            if model.geom_bodyid[a] != self.head and model.geom_bodyid[b] != self.head:
                continue
            mj.mj_contactForce(model, data, i, self.wrench)
            if self.wrench[0] <= 1e-6:
                continue
            if {a, b} != {self.tip, self.cap[key]}:
                self.failure = 'off_target_contact'
                return
            self.force += float(self.wrench[0])
        travel = data.qpos[self.travel[key]]
        self.peak_force = max(self.peak_force, self.force)
        self.peak_travel = max(self.peak_travel, float(travel))
        if self.force > MAX_FORCE_N or travel > 0.000225:
            self.failure = 'excess_force' if self.force > MAX_FORCE_N else 'overtravel'
            return
        if not self.pressed and travel >= PRESS_M and self.force > 0:
            if self.lift:
                self.failure = 'repeated_pulse'
                return
            self._logic(1 << key)
            expected = 0 if key == self.open_channel else 1
            if self.signals[0] != 1 or self.signals[key] != expected or (key == 0 and self.leds[0] != 1):
                self.failure = 'missing_signal'
                return
            self.rise = data.time
        if self.pressed:
            self.high = data.time - self.rise
            if self.high > self.max_high:
                self.failure = 'pulse_too_long'
                return
            self.lift = self.high >= self.min_high
            if travel <= RELEASE_M:
                self._logic(0)
                if not self.lift:
                    self.failure = 'pulse_too_short'
                    return
                self.widths.append(round(self.high * 1000, 4))
        if self.lift and not self.pressed and self.force == 0 and travel < 0.00001:
            if data.site_xpos[self.tcp, 2] < self.keys[key, 2] + CLEARANCE_M:
                return
            if self.signals[0] != 0 or self.signals[key] != 0 or any(self.leds):
                self.failure = 'stuck_high'
                return
            self.stage += 1
            self.success = not self.diagnose and self.stage == len(self.sequence)
            self.lift = False
            self.high = 0.0

    def _observe(self):
        key = self.keys[self.key]
        delta = key - self.home - self.target
        tip = key - self.data.site_xpos[self.tcp]
        state = np.array(
            [
                *(delta * 1000),
                *(tip * 1000),
                self.lift,
                self.stage / len(self.sequence),
                self.high * 1000,
                self.force,
                *self.leds,
                *self.signals,
                self.data.time,
            ],
            np.float32,
        )
        if self.diagnose:
            state = np.concatenate([state, self.seen], dtype=np.float32)
        if self.observation_mode == 'rgb':
            return {'state': state, 'rgb': self._pixels()}
        return state

    def _info(self):
        return {
            'task_id': self.task_id,
            'is_success': self.success,
            'failure': self.failure,
            'time_s': self.data.time,
            'completed': self.stage,
            'peak_force_N': self.peak_force,
            'peak_travel_m': self.peak_travel,
            'channels': self.signals,
            'connected': self.connected,
            'powered': self.powered,
            'analyzer_online': self.analyzer_online,
            'reported': self.reported,
            'edges': tuple(self.edges),
            'pulse_ms': tuple(self.widths),
            'leds': self.leds,
        }

    def hold_action(self):
        return np.zeros(self.action_space.shape, np.float32)

    def step(self, action):
        command = self._action(action)
        reporting = self.diagnose and self.stage == len(self.sequence)
        # Hold the retracted head while the controller reads the recorded channels.
        motion = np.zeros(3) if reporting else command[:3]
        desired = np.clip(self.target + motion * self.increment, *self.limits)
        delta = (desired - self.target) / self.frames
        previous = self.stage + min(1.0, self.high / self.min_high) * 0.5
        self.steps += 1
        for _ in range(self.frames):
            self.target += delta
            self.data.ctrl[self.drives] = self.target
            mj.mj_step(self.model, self.data)
            self._sample()
            if self.failure or self.success:
                break
        if reporting and not self.failure:
            votes = np.flatnonzero(command[3:] > 0.5)
            if len(votes) > 1:
                self.failure = 'ambiguous_report'
            elif len(votes) == 1:
                self.reported = int(votes[0]) + 1
                self.success = self.reported == self.open_channel
                if not self.success:
                    self.failure = 'incorrect_channel'
        if self.data.warning.number.any() or not np.isfinite(self.data.qacc).all():
            self.failure, self.success = 'unstable_dynamics', False
        terminated = self.success or self.failure is not None
        truncated = self.steps >= self.horizon and not terminated
        self._active = not (terminated or truncated)
        reward = float(self.success) - float(bool(self.failure))
        if self.reward_mode == 'dense':
            progress = self.stage + min(1.0, self.high / self.min_high) * 0.5
            reward += (progress - previous) / len(self.sequence)
        return self._observe(), reward, terminated, truncated, self._info()


def make_robot(*, task, record, catalog, **kwargs):
    spec = catalog['tasks'].get(task, {})
    if spec.get('robot') != record['id']:
        raise ValueError('The XYZ fixture requires a calibrated FPGA task')
    return make_task(record=spec, catalog=catalog, robot=record['id'], **kwargs)


def make_task(*, record, catalog, robot=None, room=None, **kwargs):
    if room not in (None, record['room']) or robot not in (None, record['robot']):
        raise ValueError('Use the FPGA bench and its calibrated XYZ head')
    return BoardTest(record, catalog, **kwargs)
