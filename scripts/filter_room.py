"""Rebuild the Live reflection mips offline: python scripts/filter_room.py.

Input: the original 128² RGBA16F studio cube and 32³ RGBA8 display LUT.
Output: those same bytes followed by 64² ... 1² RGBA16F cubes, replacing
any earlier mips. Only NumPy is required; Pages serves the baked result.
"""
from pathlib import Path

import numpy as np

ROOM = Path(__file__).resolve().parents[1] / 'assets/lighting/live.bin'
EDGE = 128
BASE_BYTES = 6 * EDGE**2 * 8
PREFIX = BASE_BYTES + 32**3 * 4


def directions(size):
    """Unit vectors in WebGL cube order, with Y up and no vertical flip."""
    axis = (np.arange(size) + .5) * (2 / size) - 1
    s, t = np.meshgrid(axis, axis)
    one = np.ones_like(s)
    faces = [(one, -t, -s), (-one, -t, s), (s, one, t),
             (s, -one, -t), (s, -t, one), (-s, -t, -one)]
    rays = np.stack([np.stack(face, axis=-1) for face in faces])
    return (rays / np.sqrt(1 + s*s + t*t)[..., None]).reshape(-1, 3)


def filter_mips(cube):
    """Integrate every source texel to avoid noise around small bright lights."""
    rays = np.ascontiguousarray(directions(EDGE).T)
    u, v = np.meshgrid(*[np.linspace(-1, 1, EDGE + 1)] * 2)
    area = np.arctan2(u*v, np.sqrt(1 + u*u + v*v))
    solid_angle = np.diff(np.diff(area, axis=0), axis=1)
    # Integrating alpha = 1 gives the normalization for each direction.
    radiance = np.ascontiguousarray(
        (cube * solid_angle[..., None]).reshape(-1, 4).T)

    for level in range(1, 8):
        roughness = min(1., .1 * 2**(.5 * level))
        axes = directions(EDGE >> level)
        out = np.empty((len(axes), 4), dtype='<f2')
        for i in range(0, len(axes), 8):
            # GGX split-sum prefilter with V = N, H = normalize(V + L):
            # (N.H)^2 = (1 + N.L)/2. The weight is D(H) max(0, N.L).
            # Constants independent of L cancel in the normalized integral.
            nl = np.einsum('ik,kj->ij', axes[i:i+8], rays)
            d = 1 + (.5 * (roughness**4 - 1)) * (1 + nl)
            np.maximum(nl, 0, out=nl)
            nl /= np.square(d, out=d)
            rgba = np.einsum('ij,kj->ik', nl, radiance)
            out[i:i+8] = rgba / rgba[:, 3:4]
        yield out.tobytes()


def with_mips(data):
    if len(data) not in (PREFIX, PREFIX + 6 * 8 * (EDGE**2 - 1) // 3):
        raise ValueError('Unexpected lighting file size')
    cube = np.frombuffer(data, dtype='<f2', count=BASE_BYTES // 2).reshape(6, EDGE, EDGE, 4)
    if not np.isfinite(cube).all() or not np.all(cube[..., 3] == 1):
        raise ValueError('Expected a finite, opaque studio probe')
    return data[:PREFIX] + b''.join(filter_mips(cube))


if __name__ == '__main__':
    ROOM.write_bytes(with_mips(ROOM.read_bytes()))
