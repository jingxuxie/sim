"""Optical task runner. Python owns the MuJoCo model; Node evaluates measured
poses using the same optics and task predicates as the browser.
"""
import argparse
import json
from math import ceil, expm1, pi
import os
import subprocess

import numpy as np

import cards
import drivers
from lab import HERE, Lab, dump


class Benchmark:
    """Use as a context manager. reset() returns a report; act() applies a
    fixture command; step() integrates native contacts without fixture motion.
    Pass lab=Lab(spec, custom_xml) to evaluate a robot on the same bench.
    """
    def __init__(self, *, lab=None, contact=False, visual=False):
        self.lab = lab
        self.custom = lab is not None
        self.contact = contact
        self.visual = visual
        self.process = subprocess.Popen(
            [os.getenv("NODE_BIN","node"), str(HERE/"tasks"/"server.mjs")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8')

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    def close(self):
        self.process.stdin.close()
        self.process.stdout.close()
        self.process.wait()

    def _send(self, op, **kw):
        self.process.stdin.write(dump(dict(op=op, **kw))+'\n')
        self.process.stdin.flush()
        msg = self.process.stdout.readline()
        if not msg:
            raise RuntimeError("Optical task scorer stopped")
        result = json.loads(msg)
        if isinstance(result,dict) and "error" in result:
            raise ValueError(result["error"])
        return result

    def catalog(self,seed=0):
        return self._send('list',seed=seed)

    def controls(self):
        """Public task adjustments, allowed settings and card path names."""
        return self._send('controls')

    def reset(self,task_id,seed=0):
        task = self._send('task',id=task_id,seed=seed)
        if not self.lab or self.lab.spec['id'] != task['setup']:
            if self.custom:
                raise ValueError('Task requires '+task['setup'])
            self.lab = Lab.load(task['setup'],visual=self.visual)
        lab = self.lab
        self.task = task
        self.driver = None
        self.supported = set()
        self.card_ids = set()
        lab.reset(task.get('preset',0))
        spec = {k:lab.spec[k] for k in ('id','components','sites','joints','blockers','start')}
        start = self._send('reset',id=task_id,seed=seed,spec=spec,state=lab.observe())
        for a in start:
            self._apply(a)
        return self._score({})

    def _score(self,action):
        self.state = self.lab.observe()
        q=self.state['q']
        moving=any(j['name']=='height' and j['comp'] not in self.supported
                   and q[j['lock']]>=60-1e-6 and q[j['id']]>j['lo']+1e-6
                   for j in self.lab.locks)
        self.state.update(driver=self.driver,supported=sorted(self.supported),moving=moving)
        result = self._send('score',state=self.state,action=action)
        self.signals = result['signals']
        self.report = result['report']
        return self.report

    def act(self,action):
        """Validate and apply one guided action, setting or monitor capture."""
        a = self._send('action',action=action)
        if self.contact and not ('settings' in a or 'capture' in a):
            raise ValueError('Only settings and capture are available in contact mode')
        self._apply(a)
        return self._score(a)

    def step(self,steps=1):
        """Release fixture holds; integrate and assess every 2 ms, stopping
        on success or failure. Sample damage cannot hide between observations.
        """
        if self.report['status']!='active':
            raise ValueError("This attempt has ended. Reset the task to try again.")
        if not isinstance(steps,int) or steps<1:
            raise ValueError("Expected a positive number of MuJoCo steps")
        self.driver = None
        self.supported.clear()
        self.card_ids.clear()
        if self.lab.assembly:self.lab.assembly.held=None
        for _ in range(steps):
            self.lab.step()
            if self._score({'steps':1})['status']!='active':break
        return self.report

    def _park(self):
        if self.driver:drivers.park(self.lab,self.driver["tool"])
        self.driver=None

    def _apply(self,a):
        lab=self.lab
        if len(a)!=1:raise ValueError('Specify one action at a time')
        op,value=next(iter(a.items()))
        if op=='settings':
            for k,edit in value.items():lab.settings.setdefault(k,{}).update(edit)
        elif op=='park':self._park()
        elif op=='support':
            (self.supported.add if value['on'] else self.supported.discard)(value['id'])
        elif op=='card':
            tool=value['tool']
            if tool not in cards.CARDS:raise ValueError('Unknown viewing card')
            if value.get('park'):
                cards.park(lab,tool)
                self.card_ids.discard(tool)
            else:
                cards.place(lab,tool,value['gap'],value.get('fraction',.5),
                            uv=value.get('uv',(0,0)),roll=value.get('roll',0))
                self.card_ids.add(tool)
        elif op=='assembly':
            if not lab.assembly:raise ValueError('No kit on this bench')
            if self.driver:raise ValueError('Park the driver before moving a part')
            lab.assembly.act(value)
        elif op in ('drive','seat','q','flip','dt'):
            # An obstructed fixture command rolls back the driver, each
            # moved joint and any lock that caught during the attempt.
            d,m=lab.data,lab.model
            old=d.qpos.copy(),d.qvel.copy(),d.eq_active.copy(),m.eq_data.copy(),d.time,self.driver
            try:
                if op in ('drive','seat'):self._drive(value,op=='drive')
                elif op=='dt':self._advance(value)
                else:
                    if op=='flip':value={value:90 if lab.value(value)<45 else 0}
                    if self.driver and self.driver['joint'] in value:self._park()
                    lab.set(value)
                if self.driver and (obstacle:=drivers.follow(lab,**self.driver)):
                    raise ValueError('Driver obstructed by '+obstacle)
                lab.forward()
                for tool in self.card_ids:
                    if obstacle:=drivers.obstruction(lab,tool):raise ValueError('Card obstructed by '+obstacle)
            except (KeyError,ValueError):
                d.qpos[:],d.qvel[:],d.eq_active[:],m.eq_data[:],d.time,self.driver=old
                lab.forward()
                raise
        elif op!='capture':raise ValueError('Unknown action: '+op)

    def _advance(self,dt):
        """Passive post slip during fixture turns; other controls are held."""
        if dt<0 or not np.isfinite(dt):raise ValueError('Invalid elapsed time')
        lab=self.lab
        m,d=lab.model,lab.data
        d.time+=dt
        pending=np.flatnonzero(lab._vertical & ~d.eq_active[lab._eq].astype(bool))
        if not len(pending):return
        mass=lab.assembly.payload(lab._mass) if lab.assembly else lab._mass
        for i in pending:
            j=lab.locks[i]
            if j['comp'] in self.supported:continue
            k=lab._dof[i]
            tau=mass[sum(lab._vertical[:i])]/m.dof_damping[k]
            terminal=m.opt.gravity[2]*tau
            diff=(terminal-d.qvel[k])*(-expm1(-dt/tau))
            floor=.001*j['lo']
            pos=d.qpos[lab._q[i]]+terminal*dt-diff*tau
            d.qpos[lab._q[i]]=max(floor,pos)
            d.qvel[k]=d.qvel[k]+diff if pos>floor else 0
            if j.get('kit'):lab.assembly.sync({j['id']:True})
        lab.forward()

    def _drive(self,request,turn):
        lab=self.lab
        key,tool=request['joint'],request['tool']
        j=lab.joints[key]
        if j.get('kit') and not lab.assembly.mounted(j['comp']):raise ValueError('Mount that part first')
        driver=next((c for c in lab.spec['components'] if c['id']==tool and c['kind']=='driver'),None)
        if not driver or 'socket' not in j:raise ValueError('Unknown driver or socket')
        index=request.get('index')
        if not self.driver or (key,tool)!=(self.driver['joint'],self.driver['tool']) or (
                index is not None and index!=self.driver.get('index',0)):
            self._park()
            options=range(6) if index is None and driver.get('reach') else [index or 0]
            for i in options:
                try:drivers.seat(lab,key,tool,index=i)
                except ValueError:
                    if i==options[-1]:raise
                else:
                    self.driver=dict(joint=key,tool=tool,index=i)
                    break
        if not turn:return
        start=lab.value(key)
        delta=float(np.clip(start+request['delta'],j['lo'],j['hi'])-start)
        duration=max(.2,abs(delta)/420)
        sweep=90*driver['hex']/(pi*driver['reach']) if driver.get('reach') else 90
        # Cubic interpolation peaks at 1.5 times the average angular rate.
        count=ceil(max(duration/.05,1.5*abs(delta)/sweep))
        for i in range(1,count+1):
            self._advance(duration/count)
            u=i/count
            lab.set({key:float(np.clip(start+delta*u*u*(3-2*u),j['lo'],j['hi']))})
            if obstacle:=drivers.follow(lab,**self.driver):
                raise ValueError('Turn obstructed by '+obstacle)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pick",nargs="*",help="task ID or setup (default: all)")
    parser.add_argument("--seed",type=int,default=0)
    parser.add_argument("--list",action="store_true")
    parser.add_argument("--trace",action="store_true",help="print outcomes after each action")
    args=parser.parse_args()
    with Benchmark() as env:
        selected=[t for t in env.catalog(args.seed) if not args.pick or
                  t['setup'] in args.pick or t['id'] in args.pick]
        if not selected:parser.error('No such task. Try --list.')
        if args.list:
            for t in selected:print(t['id'],t['title'])
            return
        for t in sorted(selected,key=lambda t:t['setup']):
            task_id=t['id']
            report=env.reset(task_id,args.seed)
            if report['status']!='active':raise RuntimeError(f'{task_id}: invalid initial state')
            for a in env.task['demo']:
                report=env.act(a)
                if args.trace:print(task_id,a.get('say',''),dump(report))
                if report['status']!='active':break
            if report['status']!='success':raise RuntimeError(f'{task_id}: {dump(report)}')
        print(f"{len(selected)} native fixture demos passed; seed {args.seed}")


if __name__=='__main__':main()
