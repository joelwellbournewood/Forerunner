C=2211d9704b4048b9deae662d09f7b12056a454a7
gg(){ local p="$1"; shift; git -C /home/user/Forerunner grep -n -I -e "$p" $C -- "$@" | sed "s/^$C://"; }
ggl(){ local p="$1"; shift; git -C /home/user/Forerunner grep -l -I -e "$p" $C -- "$@" | sed "s/^$C://"; }
gs(){ git -C /home/user/Forerunner show $C:"$1"; }
