#!/bin/sh
# Needs clang and lld. The result is part of the repository, so nobody else has to compile it.
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -msimd128 -mbulk-memory -ffast-math -nostdlib -Wl,--no-entry -Wl,-z,stack-size=65536 -Wl,--strip-all -o kernel.wasm kernel.c
