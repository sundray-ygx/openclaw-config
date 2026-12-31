#!/bin/sh
# 校验器骨架:读文件→判一个条件→吐一个证据片段。照抄改判据即可。
target="$1"
if [ -s "$target" ]; then
  printf '{"checker":"example-check","pass":true,"findings":[]}\n'
else
  printf '{"checker":"example-check","pass":false,"findings":["%s 缺失或为空"]}\n' "$target"
fi
