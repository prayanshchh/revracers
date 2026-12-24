import math

SIZE = 2048
FRONT = (0, 0, 768, 896)
BACK = (768, 0, 768, 896)
ARM = {1: (0, 896, 768, 512), -1: (768, 896, 768, 512)}
LEG = {1: (0, 1408, 1024, 640), -1: (1024, 1408, 1024, 640)}
HELMET = {1: (1536, 0, 512, 448), -1: (1536, 448, 512, 448)}
GLOVE = (1536, 896, 256, 256)
BRIGHT_GLOVE = (1792, 896, 256, 256)
BOOT = (1536, 1152, 192, 192)
CUFF = (1728, 1152, 64, 192)
COLLAR = (1792, 1152, 256, 64)
RADIO = (1792, 1216, 128, 128)
HOOD = (1920, 1216, 128, 128)
BELT = (1536, 1344, 512, 64)

TORSO_AXIS = 0.03
TORSO_GIRTH = (0.19, 0.14)
TORSO_LOW = 0.99
SHOULDER_TURN = 1.4
SHOULDER_REACH = 0.115
TORSO_TOP = SHOULDER_TURN + SHOULDER_REACH * math.pi / 2
ARM_NEAR, ARM_FAR = 0.175, 0.765
LEG_TOP, LEG_FOOT = 1.0, 0.13
PAD = 10


def place(rect, across, down, pad=PAD):
    x, y, width, height = rect
    return x + pad + across * (width - 2 * pad), y + pad + down * (height - 2 * pad)


def torso(front, angle, climb):
    across = 0.5 + angle / math.pi * (1 if front else -1)
    return place(FRONT if front else BACK, across, (TORSO_TOP - climb) / (TORSO_TOP - TORSO_LOW))


def sleeve(side, reach, angle):
    return place(ARM[side], (reach - ARM_NEAR) / (ARM_FAR - ARM_NEAR), 0.5 + side * angle / (2 * math.pi))


def trouser(side, height, angle):
    return place(LEG[side], (LEG_TOP - height) / (LEG_TOP - LEG_FOOT), 0.5 + side * angle / (2 * math.pi))


def shell(side, back, up):
    return place(HELMET[side], 0.5 + side * back / math.pi, 0.5 - up / math.pi)
