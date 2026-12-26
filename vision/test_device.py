import numpy as np
import pytest
from device import fit_corners, order_corners

cv2 = pytest.importorskip("cv2")


def phone(quad: list[list[float]], shape: tuple[int, int] = (540, 960), rounding: int = 14) -> np.ndarray:
    """Filled quad with rounded corners."""
    mask = np.zeros(shape, np.uint8)
    cv2.fillConvexPoly(mask, np.array(quad, np.int32), 1)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (rounding * 2 + 1,) * 2)
    return cv2.morphologyEx(mask, cv2.MORPH_OPEN, disc) > 0


TILTED = [[380, 90], [540, 120], [490, 440], [325, 405]]


def test_rounded_corners_are_extended_to_the_true_corner() -> None:
    quad = fit_corners(phone(TILTED))
    assert quad is not None
    assert np.abs(quad - np.array(TILTED)).max() < 4


def test_fingers_over_one_side_do_not_move_the_corners() -> None:
    mask = phone(TILTED)
    hand = np.zeros_like(mask)
    hand[230:270, 470:640] = True
    hand[300:340, 455:640] = True
    quad = fit_corners(mask & ~hand, hand)
    assert quad is not None
    assert np.abs(quad - np.array(TILTED)).max() < 6


def test_covered_bottom_corners_are_refused_not_guessed() -> None:
    mask = phone(TILTED)
    palm = np.zeros(mask.shape, np.uint8)
    cv2.fillConvexPoly(palm, np.array([[300, 470], [560, 170], [640, 540], [300, 540]], np.int32), 1)
    hand = palm > 0
    assert fit_corners(mask & ~hand, hand) is None


def test_phone_running_out_of_the_picture_is_refused() -> None:
    assert fit_corners(phone([[380, -60], [540, -30], [490, 440], [325, 405]])) is None
    assert fit_corners(phone([[-50, 90], [110, 120], [60, 440], [-105, 405]])) is None


def test_round_and_empty_shapes_are_refused() -> None:
    disc = np.zeros((400, 400), np.uint8)
    cv2.circle(disc, (200, 200), 90, 1, -1)
    assert fit_corners(disc > 0) is None
    assert fit_corners(np.zeros((400, 400), bool)) is None


def test_order_starts_at_the_phone_top_left() -> None:
    upright = np.array([[10, 90], [50, 90], [50, 10], [10, 10]], float)
    assert order_corners(upright).tolist() == [[10, 10], [50, 10], [50, 90], [10, 90]]
