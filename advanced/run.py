"""List tasks, replay fixture sequences, or evaluate Python robot policies."""
import argparse
import importlib
import json
from pathlib import Path

from env import Env, HERE

def evaluate(task,policy,*,bases=None,seconds=90,images=False,mobile=False):
    """Call policy(observation) at 20 Hz; give it only robot-mode actions."""
    if seconds<=0:raise ValueError("Timeout must be positive")
    e=Env(task,robot=True,bases=bases,visual=images,mobile=mobile)
    obs=e.observation()
    if images:
        import mujoco as mj
        renderer=mj.Renderer(e.m,height=240,width=320,max_geom=e.m.ngeom+1000)
    try:
        for _ in range(int(seconds*20)):
            obs['instruction']=e.task['steps'][e.stage]['label']
            obs['target']={n:tuple(pair) for n,pair in e.step_goal.items()}
            if not e.arrived:
                obs['instruction']='Drive either base into its work zone and stop'
                obs['target']={}
            if images:
                obs['rgb']={}
                for i in range(e.m.ncam):
                    renderer.update_scene(e.d,camera=i)
                    obs['rgb'][e.m.camera(i).name]=renderer.render().copy()
            action=policy(obs)
            if action is None:action={}
            if set(action)-{'arms','motors','drive'}:raise ValueError("Expected arms, motors and/or drive")
            obs=e.step(action.get('motors'),arms=action.get('arms'),drive=action.get('drive'),ticks=5)
            if obs['success'] or obs['failure']:break
    finally:
        if images:renderer.close()
    obs['timeout']=not (obs['success'] or obs['failure'])
    obs['bases']={k:v['base'] for k,v in e.rig['arms'].items()}
    return obs

def main():
    a=argparse.ArgumentParser(description=__doc__)
    sub=a.add_subparsers(dest="command",required=True)
    sub.add_parser("list")
    replay=sub.add_parser("replay",help="Play a fixture reference (not robot actions)")
    replay.add_argument("task",nargs="?",default="all")
    robot=sub.add_parser("agent",help="Evaluate a Python robot policy on a task")
    robot.add_argument("task")
    robot.add_argument("policy",help="Importable module:callable")
    robot.add_argument("--seconds",type=float,default=90)
    robot.add_argument("--bases",type=Path,help="JSON object of left/right x,y,z,yaw in SI")
    robot.add_argument("--images",action="store_true",help="Provide the three RGB camera feeds")
    robot.add_argument("--mobile",action="store_true",help="Use wheeled bases and require a scored approach")
    args=a.parse_args()
    tasks=json.loads((HERE/"tasks.json").read_text())
    if args.command=='list':
        for t in tasks:print(f"{t['id']:21s}  {t['title']}")
    elif args.command=='replay':
        ids=[t['id'] for t in tasks] if args.task=='all' else [args.task]
        for name in ids:
            r=Env(name).replay()
            print(json.dumps({k:r[k] for k in ('task','mode','stage','success','time','max_penetration_mm')}))
    else:
        module,func=args.policy.split(':')
        policy=getattr(importlib.import_module(module),func)
        bases=json.loads(args.bases.read_text()) if args.bases else None
        print(json.dumps(evaluate(args.task,policy,seconds=args.seconds,bases=bases,images=args.images,
                                  mobile=args.mobile),indent=2))

if __name__=='__main__':main()
