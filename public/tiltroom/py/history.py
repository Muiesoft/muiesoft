from typing import NamedTuple

import numpy as np

MAX_HIST = 32
TOKEN_DIM = 16
FOLD, CALL, CHECK, BET, RAISE, ALL_IN_CALL, ALL_IN_BET, ALL_IN_RAISE = range(8)


class Move(NamedTuple):
    local: int
    kind: int
    street: int
    amount: int
    pot: int
    call: int


def empty_history():
    return []


def append_move(hist, move):
    hist.append(move)
    if len(hist) > MAX_HIST:
        del hist[:-MAX_HIST]
    return hist


def push_history(hist, seat, action, street, amount, pot):
    return append_move(hist, (int(seat), int(action), int(street), float(amount), float(pot)))


def note(hist, state, seat, action, local=None, street=None, amount=None):
    if street is None:
        street = 0 if state.street_index is None else int(state.street_index)
    if amount is None:
        idx = local if local is not None else state.actor_index
        amount = float(state.bets[idx]) if idx is not None else 0.0
    pot = float(state.total_pot_amount)
    return push_history(hist, seat, action, int(street), amount, pot)


def note_hand(hist, hand, seat, action):
    return append_move(hist, hand.last_move)


def encode_history(hist, n_actions, start_stack):
    tokens = np.zeros((MAX_HIST, TOKEN_DIM), dtype=np.float32)
    start = max(float(start_stack), 1.0)
    n = min(len(hist), MAX_HIST)
    for i, move in enumerate(hist[-MAX_HIST:]):
        seat, action, street = move[:3]
        tokens[i, 0] = 1.0
        tokens[i, 1] = seat / 5.0
        if 0 <= action < n_actions and action < 13:
            tokens[i, 2 + min(action, 12)] = 1.0
        tokens[i, 15] = min(street, 3) / 3.0
    extra = np.zeros(2, dtype=np.float32)
    if hist:
        extra[0] = hist[-1][3] / start
        extra[1] = hist[-1][4] / start
    return tokens, extra, n
