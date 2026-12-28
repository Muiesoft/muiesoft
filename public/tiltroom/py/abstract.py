from engine import CALL, FOLD, clear_cache, to_call

FOLD, CALL, MINR, OPEN2, OPEN25, OPEN3, OPEN4, BET33, HALF, THREE_Q, POT, OVER, ALLIN = range(13)
N_ACTIONS = 13
PREFLOP_BB = {
    OPEN2: 2.0,
    OPEN25: 2.5,
    OPEN3: 3.0,
    OPEN4: 4.0,
}
POT_FRAC = {
    BET33: 0.33,
    HALF: 0.50,
    THREE_Q: 0.75,
    POT: 1.00,
    OVER: 1.50,
}


def raise_targets(state, bb):
    i = state.actor_index
    match = max(state.bets)
    call_amt = match - state.bets[i]
    pot_after = state.total_pot_amount + call_amt
    mn = state.min_completion_betting_or_raising_to_amount
    mx = state.max_completion_betting_or_raising_to_amount
    raw = {MINR: mn, ALLIN: mx}
    street = 0 if state.street_index is None else int(state.street_index)
    if street == 0:
        for a, k in PREFLOP_BB.items():
            raw[a] = int(k * bb)
    for a, f in POT_FRAC.items():
        raw[a] = int(match + f * pot_after)
    out = {}
    for a, v in raw.items():
        if v is None or mn is None or mx is None:
            out[a] = None
        else:
            out[a] = min(mx, max(mn, v))
    return out


def legal_mask(state, bb):
    mask = [0] * N_ACTIONS
    if state.actor_index is None:
        return mask
    call_amt = to_call(state)
    if state.can_fold() and call_amt > 0:
        mask[FOLD] = 1
    if state.can_check_or_call():
        mask[CALL] = 1
    if state.can_complete_bet_or_raise_to():
        seen = set()
        targets = raise_targets(state, bb)
        for a in (MINR, OPEN2, OPEN25, OPEN3, OPEN4, BET33, HALF, THREE_Q, POT, OVER, ALLIN):
            amt = targets.get(a)
            if amt is None or amt in seen:
                continue
            if state.can_complete_bet_or_raise_to(amt):
                mask[a] = 1
                seen.add(amt)
    elif state.can_check_or_call() and call_amt >= state.stacks[state.actor_index] and call_amt > 0:
        mask[ALLIN] = 1
    if sum(mask) == 0 and state.can_check_or_call():
        mask[CALL] = 1
    return mask


def apply_action(state, action, bb):
    mask = legal_mask(state, bb)
    illegal = mask[action] == 0
    if illegal:
        if mask[CALL]:
            action = CALL
        elif mask[FOLD]:
            action = FOLD
        else:
            action = next(i for i, v in enumerate(mask) if v)
    if action == FOLD:
        state.fold()
    elif action == CALL:
        state.check_or_call()
    elif action == ALLIN and not state.can_complete_bet_or_raise_to():
        state.check_or_call()
    else:
        state.complete_bet_or_raise_to(raise_targets(state, bb)[action])
    clear_cache(state)
    return illegal


def map_legacy(action):
    table = {0: FOLD, 1: CALL, 2: MINR, 3: HALF, 4: THREE_Q, 5: POT, 6: OVER, 7: ALLIN}
    return table.get(int(action), CALL)
