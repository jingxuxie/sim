"""Evaluate a trusted local policy on the guided optical fixture track."""
import argparse
from copy import deepcopy
import json
import runpy

from benchmark import Benchmark

COMMANDS = ('q','flip','settings','capture','card','drive','seat','park','support','assembly','dt')


def _run(env, policy, task_id, seed, budget):
    env.reset(task_id, seed)
    task = {k:env.task.get(k) for k in ('id','setup','title','goal','detector','limit')}
    controls = env.controls()
    invalid, error, status = 0, None, 'timeout'
    for step in range(budget):
        obs = dict(task=task, controls=controls, state=env.state, signals=env.signals,
                   report=env.report, step=step, remaining=budget-step, error=error)
        try:
            action = policy(deepcopy(obs))
        except Exception as exc:
            status, error = 'policy_error', f'{type(exc).__name__}: {exc}'
            break
        try:
            if not isinstance(action,dict) or len(action)!=1 or next(iter(action)) not in COMMANDS:
                raise ValueError('Return one fixture command: '+', '.join(COMMANDS))
            env.act(action)
        except (ValueError, KeyError, TypeError, OverflowError) as exc:
            invalid += 1
            error = str(exc)
            continue
        error = None
        if env.report['status'] != 'active':
            status = env.report['status']
            break
    return {**env.report, 'seed':seed, 'status':status, 'commands':step+1,
            'invalid':invalid, 'error':error}


def evaluate(policy, pick=(), seeds=range(1), max_commands=64):
    """policy(observation) -> one fixture action. Reset policy memory at
    step zero. pick accepts task IDs and/or bench names; omit for all.
    Return one scored result per task and seed and an overall success rate.
    """
    if not isinstance(max_commands,int) or max_commands<1:
        raise ValueError('max_commands must be a positive integer')
    seeds = tuple(seeds)
    if not seeds or any(type(s)!=int or not 0<=s<=999999 for s in seeds):
        raise ValueError('Specify one or more seeds from 0 through 999999')
    pick = {pick} if isinstance(pick,str) else set(pick)
    results = []
    with Benchmark() as env:
        tasks = env.catalog(seeds[0])
        unknown = pick-{t[k] for t in tasks for k in ('setup','id')}
        if unknown:
            raise ValueError('Unknown task or bench: '+', '.join(sorted(unknown)))
        for t in sorted(tasks,key=lambda t:t['setup']):
            if pick and t['id'] not in pick and t['setup'] not in pick:
                continue
            for seed in seeds:
                results.append(_run(env,policy,t['id'],seed,max_commands))
    passed = sum(r['status']=='success' for r in results)
    return dict(track='fixture', max_commands=max_commands, episodes=len(results),
                passed=passed, success_rate=passed/len(results), results=results)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('policy',help='Python file that defines policy(observation)')
    parser.add_argument('pick',nargs='*',help='task IDs or bench names (default: all)')
    parser.add_argument('--seed',type=int,default=0,help='first seed')
    parser.add_argument('--count',type=int,default=1,help='number of consecutive seeds')
    parser.add_argument('--max-commands',type=int,default=64)
    args = parser.parse_args()
    policy = runpy.run_path(args.policy).get('policy')
    if not callable(policy):parser.error('Define policy(observation) in the policy file.')
    result = evaluate(policy,args.pick,range(args.seed,args.seed+args.count),args.max_commands)
    print(json.dumps(result,indent=2,ensure_ascii=False))


if __name__=='__main__':main()
