"""Check each FPGA package pin against KiCad and enumerate the combinational RTL."""

import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
NETS = {
    'button_n': '/~{BUTTON}',
    'key1': '/P2_9',
    'key2': '/P2_4',
    'key3': '/P2_10',
    'ledg_n': '/~{LEDG}',
    'parity': '/P2_7',
}


def check_connections(drawing):
    # The Pmod connector is on the far side of two series resistor arrays.
    nets = {(p[0], p[1]): p[-1] for p in drawing['pads']}
    loom = json.loads((ROOT.parent / 'logic8_harness/drawing.json').read_text())
    wiring = {name: pin for name, pin, *_ in loom['terminals'] if pin is not None}

    def check(reference, pin, expected):
        actual = nets[reference, str(pin)]
        if actual != expected:
            raise ValueError(f'{reference}.{pin} is on {actual}, expected {expected}')

    for channel, signal in enumerate(('parity', 'key1', 'key2', 'key3')):
        wire = NETS[signal] + 'x'
        resistor = 'R22' if channel else 'R4'
        first = (3, 3, 5, 7)[channel]
        check(resistor, first, NETS[signal])
        check(resistor, first + 1, wire)
        check('J23', wiring[f'CH{channel}'], wire)
        if channel:
            check(f'SW{channel + 1}', 1, wire)
            check(f'SW{channel + 1}', 2, '+3V3')
            check('R16', 2 * channel - 1, wire)
            check('R16', 2 * channel, 'GND')
    for lead in ('GND0', 'GND1'):
        check('J23', wiring[lead], 'GND')
    check('SW1', 1, NETS['button_n'])
    check('SW1', 2, 'GND')
    check('R13', 1, NETS['button_n'])
    check('R13', 2, '+3V3')
    check('D4', 'C', NETS['ledg_n'])
    check('D8', 'C', 'GND')
    check('R14', 1, nets['D4', 'A'])
    check('R14', 2, '+3V3')
    check('R18', 1, nets['D8', 'A'])
    check('R18', 2, NETS['parity'] + 'x')
    return wiring


def compile_fixture():
    drawing = json.loads((ROOT.parent / 'icebreaker_v10e/drawing.json').read_text())
    wiring = check_connections(drawing)
    pins = {pad[1]: pad[-1] for pad in drawing['pads'] if pad[0] == 'U6'}
    constraints = (ROOT / 'icebreaker.pcf').read_text().splitlines()
    routed = {signal: pins[pin] for op, signal, pin in map(str.split, constraints) if op == 'set_io'}
    if routed != NETS:
        raise ValueError(f'Unexpected FPGA pin assignment {routed}')
    ivl = os.environ.get('IVL_MODULE_PATH')
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / 'fixture.vvp'
        compile_args = ['-B', ivl] if ivl else []
        run_args = ['-M', ivl] if ivl else []
        subprocess.run(
            ['iverilog', *compile_args, '-s', 'testbench', '-o', target, 'fixture.v', 'testbench.v'],
            cwd=ROOT,
            check=True,
        )
        result = subprocess.check_output(['vvp', *run_args, target], cwd=ROOT, text=True)
    truth = []
    for i, line in enumerate(result.splitlines()):
        pattern, green_n, parity = line.split()
        if int(pattern, 2) != i or int(green_n) != 1 - i % 2 or int(parity) != i.bit_count() % 2:
            raise ValueError(f'Unexpected RTL result {line}')
        truth.append([int(green_n), int(parity)])
    if len(truth) != 16:
        raise ValueError('A complete four-input truth table requires 16 cases')
    files = ['fixture.v', 'icebreaker.pcf', 'testbench.v']
    return {
        'sha256': {f: hashlib.sha256((ROOT / f).read_bytes()).hexdigest() for f in files},
        'ledg_n_and_parity': truth,
        'j23': wiring,
    }


if __name__ == '__main__':
    table = compile_fixture()
    (ROOT / 'truth.json').write_text(json.dumps(table, indent=2) + '\n')
