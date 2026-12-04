#!/bin/sh
D=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/cuttest
rm -rf "$D"
mkdir -p "$D"
cd "$D" || exit 1
git init -q --bare -b main bare.git
printf '#!/bin/sh\nkill -9 $PPID\nsleep 1\nexit 1\n' > bare.git/hooks/pre-receive
chmod +x bare.git/hooks/pre-receive
git clone -q "$D/bare.git" "$D/work" 2>/dev/null
cd "$D/work" || exit 1
git -c user.name=a -c user.email=a@b commit -q --allow-empty -m x
git push -u origin main
echo "exit=$?"
