"""Publish a relocatable, verified workbench from an authored FPGA room."""

import argparse
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

from simenv.plugins import read_records

SOURCE = Path(__file__).resolve().parent
TASKS = [
    ('button_led', 'Press uButton, observe D4 and release', ['SW1'], [18, 220], 0.65),
    (
        'capture',
        'Capture a 30–70 ms pulse on CH1 and verify the CH0 parity output',
        ['SW2'],
        [30, 70],
        0.65,
    ),
    (
        'sequence',
        'Exercise the three keypad inputs in order and verify each pulse',
        ['SW2', 'SW3', 'SW4'],
        [20, 120],
        1.8,
    ),
    (
        'find_open',
        'Identify the broken lead from three input strobes and the parity trace',
        ['SW2', 'SW3', 'SW4'],
        [20, 120],
        1.8,
    ),
]


def records():
    steps = [0.35, 0.35, 0.12]
    yield {
        'kind': 'robot',
        'id': 'fpga.xyz',
        'title': 'Calibrated Cartesian switch tester',
        'entry_point': 'task.py:make_robot',
    }
    for name, title, sequence, width, seconds in TASKS:
        key = 'fpga.' + name
        extra = {'fault': 'single_open'} if name == 'find_open' else {}
        yield dict(
            kind='task',
            id=key,
            title=title,
            room='fpga.room',
            robot='fpga.xyz',
            asset='icebreaker_v10e',
            instance='dut',
            sequence=sequence,
            high_ms=width,
            increments_mm=steps,
            seconds=seconds,
            entry_point='task.py:make_task',
            **extra,
        )
        yield {
            'kind': 'policy',
            'id': key + '.reference',
            'title': 'XYZ feedback controller',
            'task': key,
            'increments_mm': steps,
            'entry_point': 'policy.py:build_policy',
        }


def pack(source, output):
    if output.exists():
        raise FileExistsError(f'Choose a fresh output directory for this revision, found {output}')
    output.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as stage:
        root = Path(stage) / 'pack'
        root.mkdir()
        for name in ['head.xml', 'task.py', 'policy.py', 'README.md', 'verify.py']:
            shutil.copyfile(SOURCE / name, root / name)
        shutil.copytree(
            SOURCE / 'rtl', root / 'rtl', ignore=shutil.ignore_patterns('__pycache__', 'compile.py')
        )
        scene = source / 'scene'
        quality = json.loads((scene / 'quality.json').read_text())
        if quality['warnings'] or quality['mode'] != 'studio':
            raise ValueError('Inspect and validate the studio render before packaging')
        (root / 'previews').mkdir()
        for name in ('room.png', 'detail.png', 'quality.json', 'report.json'):
            shutil.copyfile(scene / name, root / 'previews' / name)
        manifest = []
        for item in read_records(source):
            item.pop('source')
            if item['kind'] == 'room':
                shutil.copyfile(item['layout'], root / 'room.json')
                item['layout'] = 'room.json'
            elif item['kind'] == 'asset':
                folder = Path(item['mjcf']).parent
                target = root / 'models' / item['id']
                target.mkdir(parents=True)
                report = json.loads((folder / 'validation/report.json').read_text())
                for field in ('mjcf', 'glb'):
                    src = Path(item[field])
                    if hashlib.sha256(src.read_bytes()).hexdigest() != report[field + '_sha256']:
                        raise ValueError(f'{src} differs from its validated build')
                    item[field] = str((target / src.relative_to(folder)).relative_to(root))
                for name in ('assets', 'validation', 'previews'):
                    shutil.copytree(folder / name, target / name)
                recipe = json.loads((folder / 'asset.json').read_text())['simenv']
                for name, expected in [
                    ('drawing.json', recipe['references'][0]['sha256']),
                    ('model.py', recipe['model_sha256']),
                ]:
                    if hashlib.sha256((folder / name).read_bytes()).hexdigest() != expected:
                        raise ValueError(f'{folder / name} differs from its validated recipe')
                for name in ('asset.json', 'drawing.json', 'model.py', item['id'] + '.xml'):
                    shutil.copyfile(folder / name, target / name)
            else:
                raise ValueError('Use the fixture-only scene as the package source')
            manifest.append(item)
        manifest.extend(records())
        (root / 'simenv.json').write_text(json.dumps({'version': 1, 'records': manifest}, indent=2) + '\n')
        read_records(root)
        root.rename(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Reviewed author workspace current/ directory')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    pack(args.source, args.output)
