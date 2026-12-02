import json
import os
from pathlib import Path
import subprocess
import sys
results={}
for name in ["stories","135M","360M"]:
    outputs=[]
    for kernel,nthreads in [("native","1"),("native","3"),("scalar","1")]:
        process=subprocess.run([sys.executable,"portability.py",name,kernel],capture_output=True,check=True,
                                env={**os.environ,"OMP_NUM_THREADS":nthreads,"OPENBLAS_NUM_THREADS":"1"})
        outputs.append(json.loads(process.stdout))
    assert outputs[0]==outputs[1]==outputs[2], name
    results[name]=dict(golden=outputs[0]["digest"],fields=len(outputs[0]["wires"]),implementations=3)
    print(name,"scalar, AVX2 and three-thread AVX2 agree",flush=True)
Path(".models/portability.json").write_text(json.dumps(results))
