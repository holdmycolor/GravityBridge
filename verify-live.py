"""Run one explicitly requested verification batch on the dedicated local test profile."""
import collections, fcntl, json, os, pathlib, shutil, subprocess, sys, time, urllib.request
from urllib.parse import urlsplit

home = pathlib.Path(os.environ['GB_TEST_HOME']).resolve()
log = home / 'attached.log'
config = home / '.gemini/antigravity/custom_models.json'

def ready():
    assert shutil.which('node') and log.is_file()
    models = json.loads(config.read_text())['models']
    routes = {(m['externalModelName'],m['reasoningEffort']):m['apiUrl'] for m in models if m['enabled']}
    assert len(routes)==6 and len(set(routes.values()))==1
    url = models[0]['apiUrl']
    u = urlsplit(url)
    assert u.scheme=='http' and u.hostname=='127.0.0.1' and u.port and u.path.endswith('/v1')
    return routes, url+'/chat/completions'

def call(url,model,level,text):
    data = dict(model=model,reasoning_effort=level,messages=[dict(role='user',content='<USER_REQUEST>'+text+'</USER_REQUEST>')])
    req = urllib.request.Request(url,json.dumps(data).encode(),{'Content-Type':'application/json'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=120) as res:
        return json.load(res)['choices'][0]['message']['content'].strip()

def main():
    routes,url = ready()
    pathlib.Path('evidence').mkdir(exist_ok=True,mode=0o700)
    lock = (home/'silent-check.lock').open('a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    assert call(url,'gw-4-neon','high','GB_STATUS')=='Gemini 网页扩展已连接'
    if sys.argv[1:] == ['tools']:
        return subprocess.run(['node','tool-lab.mjs','--live'],check=True)
    assert sys.argv[1:] == ['matrix']
    with open('evidence/effort-20261214.jsonl','x') as out:
        for i,(m,l) in enumerate(routes):
            if i and call(url,m,l,'GB_STATUS')!='Gemini 网页扩展已连接':
                sys.exit('busy or offline')
            start=log.stat().st_size
            a,b=313+i*17,148+i*24
            t=time.monotonic()
            result=call(url,m,l,f'只用阿拉伯数字写出 {a} 加 {b} 的结果。')
            with log.open('rb') as f:
                f.seek(start)
                events=f.read().decode().splitlines()
            counts=collections.Counter(events)
            stages=[e[5:] for e in events if e.startswith('CHAT ')]
            ok=all(stages.count(k)==1 for k in ['send_permitted','send_clicked','response_received']) and counts['RECEIVED '+m+' '+l]==1
            row=dict(model=m,level=l,problem=f'{a}+{b}',reply=result[:80],seconds=round(time.monotonic()-t,1),verified=ok and result==str(a+b),events=stages)
            line=json.dumps(row,ensure_ascii=False)
            print(line,file=out,flush=True)
            print(m,l,row['reply'],row['seconds'],row['verified'],stages[-1:],flush=True)
            if not ok and ('send_permitted' in stages or 'relay_timeout' in stages):
                sys.exit('submission uncertain; check before continuing')

if __name__=='__main__':
    main()
