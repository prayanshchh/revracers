#include <tgfclient.h>

#include "game.h"

void GfuiKeyEventRegisterCurrent(tfuiKeyCallback)
{
}

int GfuiScreenIsActive(void *screen)
{
    return 0;
}

void GfuiMouseShow(void)
{
}

void GfScrGetSize(int *scrW, int *scrH, int *viewW, int *viewH)
{
    *scrW = 1280;
    *scrH = 720;
    *viewW = 1280;
    *viewH = 720;
}

static tMouseInfo mouseInfo = {640, 360, {0}};

tMouseInfo *GfuiMouseInfo(void)
{
    return &mouseInfo;
}

void GfuiMouseSetPos(int x, int y)
{
    mouseInfo.X = x;
    mouseInfo.Y = y;
}
