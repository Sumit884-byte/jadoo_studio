import numpy as np
from depth import depth_input_size, depth_to_png16


def test_input_size_is_patch_multiple() -> None:
    assert depth_input_size(1280, 720, 252) == (448, 252)
    assert depth_input_size(720, 1280, 252) == (252, 448)


def test_png_keeps_near_brighter() -> None:
    image = np.asarray(depth_to_png16(np.array([[1.0, 2.0], [3.0, 5.0]], dtype=np.float32)))
    assert image.min() == 0 and image.max() == 65535
    assert image[1, 1] > image[1, 0] > image[0, 1]
