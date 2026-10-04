from matte import preprocess
from PIL import Image


def test_preprocess_shape() -> None:
    image = Image.new("RGB", (640, 360), (180, 120, 90))
    batch = preprocess(image, size=64)
    assert batch.shape == (1, 3, 64, 64)
    assert batch.dtype.name == "float32"
