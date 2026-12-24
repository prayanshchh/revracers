import numpy as np


def lap(value, length):
    return ((value % length) + length) % length


def on_arc(s, start, end, length):
    return lap(s - start, length) <= lap(end - start, length)


def box(values, rows):
    padded = np.concatenate([values[-rows:], values, values[:rows]])
    return np.convolve(padded, np.ones(2 * rows + 1) / (2 * rows + 1), "valid")
