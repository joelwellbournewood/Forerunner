import os, sys, subprocess, resource, time
pw = open(sys.argv[1]).read().strip()
env = {"JAVA_HOME": "/usr/lib/jvm/java-21-openjdk-amd64", "FORERUNNER_KEYSTORE_PASSWORD_TMP": pw}
t = time.time()
subprocess.run(["/usr/lib/jvm/java-21-openjdk-amd64/bin/keytool", "-list", "-keystore", sys.argv[2], "-alias", "forerunner", "-storepass:env", "FORERUNNER_KEYSTORE_PASSWORD_TMP"], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
r = resource.getrusage(resource.RUSAGE_CHILDREN)
print(f"wall {int((time.time()-t)*1000)}ms user {r.ru_utime:.2f}s sys {r.ru_stime:.2f}s majflt {r.ru_majflt} minflt {r.ru_minflt} inblock {r.ru_inblock} (x512B = {r.ru_inblock*512/1e6:.1f} MB) nvcsw {r.ru_nvcsw} nivcsw {r.ru_nivcsw}")
