#include <emscripten/emscripten.h>

struct CarElt;
struct Situation;

void sdCameraReset()
{
}

void sdCameraUpdate(CarElt *, Situation *, double *out)
{
    for (int i = 0; i < 24; i++)
        out[i] = 0;
}

extern "C" {

EMSCRIPTEN_KEEPALIVE int sdViewKey(int, int)
{
    return 0;
}

EMSCRIPTEN_KEEPALIVE void sdViewResize(int, int)
{
}
}
