#!/bin/sh
# one keytool -list on the case's keystore with the case's environment; prints wall ms
KS=$1; PW=$2
s=$(date +%s%N)
env -i JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 FORERUNNER_KEYSTORE_PASSWORD_TMP="$PW" /usr/lib/jvm/java-21-openjdk-amd64/bin/keytool -list -keystore "$KS" -alias forerunner -storepass:env FORERUNNER_KEYSTORE_PASSWORD_TMP >/dev/null 2>&1
e=$(date +%s%N); echo $(( (e-s)/1000000 ))
