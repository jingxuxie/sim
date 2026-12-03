"""A feedback policy and contract tests for the optical fixture track."""
import math
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'optics'))
from evaluate import evaluate


def policy(obs):
    """Probe both sides, then search outward on the brighter side."""
    assert obs['task']['id']=='mt.peak'
    assert not ({'demo','start','best'} & obs['task'].keys())
    joint, = obs['controls']['joints']
    if obs['step']%2:return {'capture':obs['task']['detector']}
    scans=obs['report']['records']
    if len(scans)<2:
        angle=(-2.5,2.5)[len(scans)]
    else:
        best=max(scans,key=lambda r:r['plPower'])
        angle=math.copysign(1.5+len(scans),best['q'][joint])
    return {'q':{joint:angle}}


def invalid(obs):
    if obs['step']:
        assert obs['error'] and obs['report']['status']=='active'
        assert not obs['report']['records']
    obs['report'].update(status='success', records=[{}])
    return ({'reset':0}, {'best':{'joint':'c3.tilt','id':'spec.ccd'}},
            {'q':{'c2.tilt':0}})[obs['step']]


if __name__=='__main__':
    result=evaluate(policy, 'mt.peak', range(5), max_commands=16)
    assert result['success_rate']==1
    peaks=[r['records'][-1]['q']['c3.tilt'] for r in result['results']]
    assert min(peaks)<0<max(peaks)
    print('Five measured peaks, degrees:',peaks)
    result=evaluate(invalid, 'mt.peak', max_commands=3)
    failed,=result['results']
    assert (failed['status'],failed['commands'],failed['invalid'],failed['actions'])==('timeout',3,3,0)
    assert result['passed']==0
