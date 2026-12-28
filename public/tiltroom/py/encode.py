from math import comb

import numpy as np
from pokerkit import StandardHighHand
from engine import (
    LABEL_I,
    LABELS,
    MAX_PLAYERS,
    RANK_I,
    board_cards,
    card_index,
    legal_mask,
    to_call,
)
from history import ALL_IN_CALL, ALL_IN_RAISE

BASE_DIM = (
    52
    + 52
    + 4
    + MAX_PLAYERS
    + 12
    + MAX_PLAYERS * 6
    + len(LABELS)
    + 8
)
EXTRA_DIM = 40
OBS_DIM = BASE_DIM
FULL_DIM = BASE_DIM + EXTRA_DIM
WEEK_HISTORY = 8 * 7
WEEK_DIM = BASE_DIM + WEEK_HISTORY + 21
STRAIGHTS = [set(range(low, low + 5)) for low in range(8, -1, -1)] + [{12, 0, 1, 2, 3}]


def _one_hot(n, i):
    v = np.zeros(n, dtype=np.float32)
    if 0 <= i < n:
        v[i] = 1.0
    return v


def _draws(hole, board):
    flush = 0.0
    straight = 0.0
    if len(board) >= 3:
        suits = [c.suit.value for c in hole + board]
        for s in set(suits):
            if suits.count(s) == 4:
                flush = 1.0
        ranks = sorted({RANK_I[c.rank.value] for c in hole + board})
        if 12 in ranks:
            ranks = [-1] + ranks
        for i in range(len(ranks)):
            window = [r for r in ranks if ranks[i] <= r <= ranks[i] + 4]
            if len(window) == 4:
                straight = 1.0
    pair = 1.0 if hole[0].rank == hole[1].rank else 0.0
    suited = 1.0 if hole[0].suit == hole[1].suit else 0.0
    high = max(RANK_I[hole[0].rank.value], RANK_I[hole[1].rank.value]) / 12.0
    return flush, straight, pair, suited, high


def extra_obs(state, hero, ctx):
    out = np.zeros(EXTRA_DIM, dtype=np.float32)
    start = max(float(ctx['start_stack']), 1.0)
    pot = max(float(state.total_pot_amount), 1.0)
    stack = float(state.stacks[hero] + state.bets[hero])
    hist = ctx.get('hist') or []
    for i, move in enumerate(hist[-8:]):
        seat, action, street, amount = move[:4]
        b = i * 4
        out[b] = seat / 5.0
        out[b + 1] = action / 7.0
        out[b + 2] = min(int(street), 3) / 3.0
        out[b + 3] = float(amount) / start
    out[32] = min(stack / pot, 20.0) / 20.0
    out[33] = min(pot / max(float(ctx['bb']), 1.0), 50.0) / 50.0
    out[34] = hero / 5.0
    out[35] = float(state.bets[hero]) / start
    n = state.player_count
    for p in range(min(n, 4)):
        out[36 + p] = float(state.bets[p]) / pot
    return out


def _blockers(out, hole, board):
    premium = sum(c.rank.value in 'AK' for c in hole)
    out[0] = 1 - comb(8 - premium, 2) / comb(8, 2)
    if not board:
        return
    ranks = [RANK_I[c.rank.value] for c in board]
    suited = {}
    for card, rank in zip(board, ranks):
        suited.setdefault(card.suit, set()).add(rank)
    out[1] = (max(map(ranks.count, ranks)) - 1) / 3
    out[2] = max(map(len, suited.values())) / 5
    out[4] = sum(RANK_I[c.rank.value] == max(ranks) for c in hole) / 2
    for suit, visible in suited.items():
        if len(visible) >= 2 and len(visible) + 5 - len(board) >= 3:
            nut = next(r for r in range(12, -1, -1) if r not in visible)
            if any(c.suit == suit and RANK_I[c.rank.value] == nut for c in hole):
                out[5] = 1
    public = set(ranks)
    out[3] = max(len(run & public) for run in STRAIGHTS) / 5
    for run in STRAIGHTS:
        missing = run - public
        if len(missing) <= 2:
            if missing:
                out[6] = len(missing & {RANK_I[c.rank.value] for c in hole}) / len(missing)
            break


def _risk_premium(stacks, hero, rival, first, second):
    total = sum(stacks)
    mine, theirs = stacks[hero], stacks[rival]
    risk = min(mine, theirs)
    others = sum(s / (total - s) for i, s in enumerate(stacks) if i != hero and i != rival)

    def equity(delta):
        second_odds = others + (theirs - delta) / (total - theirs + delta)
        return (mine + delta) / total * (first + second * second_odds)

    loss = equity(-risk)
    return (equity(0) - loss) / (equity(risk) - loss) - 0.5


def _week_obs(out, state, hero, ctx, hole, board):
    n = state.player_count
    hist = ctx.get('hist') or []
    for i, move in enumerate(reversed(hist[-8:])):
        actor, kind, street, chips, pot = move[:5]
        call = move[5] if len(move) > 5 else 0
        out[7 * i:7 * i + 7] = (
            (actor - hero) % n / (n - 1),
            (street + 1) / 4,
            kind / ALL_IN_RAISE,
            kind >= ALL_IN_CALL,
            chips > call,
            chips / max(pot + chips, 1),
            min(4, max(chips - call, 0) / max(pot + call, 1)),
        )
    out = out[WEEK_HISTORY:]
    stack = state.stacks[hero]
    price = state.checking_or_calling_amount if state.actor_index == hero else 0
    cap = -state.payoffs[hero] + price
    contested = sum(min(-p, cap) for p in state.payoffs) + price
    opponents = []
    deepest = 0
    for offset in range(1, n):
        other = (hero + offset) % n
        if state.statuses[other]:
            opponents.append(other)
            effective = min(stack, max(0, state.stacks[other] + state.bets[other] - state.bets[hero]))
            out[offset - 1] = effective / max(ctx['start_stack'], 1)
            deepest = max(deepest, effective)
    behind = max(0, deepest - price)
    out[5:10] = (
        price / max(contested, 1),
        price / max(stack, 1),
        behind / max(contested + behind, 1),
        len(opponents) / (n - 1),
        max(0, len(state.actor_indices) - 1) / (n - 1),
    )
    _blockers(out[10:17], hole, board)
    if ctx.get('tournament') and opponents:
        starts = state.starting_stacks
        second = ctx.get('payout1', 0)
        out[17] = n == 3 and second > 0
        out[18] = sum(starts[i] >= starts[hero] for i in opponents) / len(opponents)
        out[19] = sum(s < starts[hero] for s in starts) / (n - 1)
        if n > 2 and second > 0:
            rival = max(opponents, key=starts.__getitem__)
            out[20] = _risk_premium(starts, hero, rival, ctx['payout0'], second)


def encode(state, hero, ctx):
    dim = int(ctx.get('obs_dim', OBS_DIM))
    obs = np.zeros(dim, dtype=np.float32)
    o = 0
    hole = state.hole_cards[hero]
    if len(hole) == 2:
        for c in hole:
            obs[o + card_index(c)] = 1.0
    o += 52
    board = board_cards(state)
    for c in board:
        obs[o + card_index(c)] = 1.0
    o += 52
    street = 0 if state.street_index is None else min(int(state.street_index), 3)
    obs[o:o + 4] = _one_hot(4, street)
    o += 4
    n = state.player_count
    pos = hero
    obs[o:o + MAX_PLAYERS] = _one_hot(MAX_PLAYERS, pos)
    o += MAX_PLAYERS
    bb = max(ctx['bb'], 1)
    start = max(ctx['start_stack'], 1)
    pot = float(state.total_pot_amount)
    call_amt = float(to_call(state)) if state.actor_index == hero else 0.0
    stack = float(state.stacks[hero] + state.bets[hero])
    obs[o] = n / MAX_PLAYERS
    obs[o + 1] = pot / start
    obs[o + 2] = call_amt / start
    obs[o + 3] = call_amt / max(pot + call_amt, 1.0)
    obs[o + 4] = stack / start
    obs[o + 5] = bb / start
    obs[o + 6] = ctx.get('hand_frac', 0.0)
    obs[o + 7] = ctx.get('level_frac', 0.0)
    obs[o + 8] = ctx.get('icm', 0.0)
    obs[o + 9] = ctx.get('payout0', 0.0)
    obs[o + 10] = ctx.get('payout1', 0.0)
    obs[o + 11] = 1.0 if ctx.get('tournament') else 0.0
    o += 12
    for p in range(MAX_PLAYERS):
        base = o + p * 6
        if p < n:
            obs[base] = 1.0
            obs[base + 1] = 1.0 if state.statuses[p] else 0.0
            obs[base + 2] = (state.stacks[p] + state.bets[p]) / start
            obs[base + 3] = state.bets[p] / start
            obs[base + 4] = 1.0 if p == hero else 0.0
            stats = ctx.get('stats', {}).get(p, (0.0, 0.0, 0.0))
            obs[base + 5] = stats[0]
        else:
            pass
    o += MAX_PLAYERS * 6
    label = None
    if len(board) >= 3 and len(hole) == 2:
        cache = getattr(state, '_hand_labels', None)
        if cache is None:
            cache = {}
            state._hand_labels = cache
        key = (hero, len(board))
        label = cache.get(key)
        if label is None:
            label = StandardHighHand.from_game(hole, board).entry.label.value
            cache[key] = label
    if label in LABEL_I:
        obs[o + LABEL_I[label]] = 1.0
    o += len(LABELS)
    flush = straight = pair = suited = high = 0.0
    if len(hole) == 2:
        flush, straight, pair, suited, high = _draws(hole, board)
    obs[o] = flush
    obs[o + 1] = straight
    obs[o + 2] = pair
    obs[o + 3] = suited
    obs[o + 4] = high
    obs[o + 5] = 1.0 if call_amt == 0 else 0.0
    obs[o + 6] = ctx.get('n_live', n) / MAX_PLAYERS
    obs[o + 7] = ctx.get('raises', 0.0)
    if dim == WEEK_DIM:
        _week_obs(obs[BASE_DIM:], state, hero, ctx, hole, board)
    elif dim >= FULL_DIM:
        obs[BASE_DIM:FULL_DIM] = extra_obs(state, hero, ctx)
    n_actions = int(ctx.get('n_actions', 8))
    mask = np.asarray(legal_mask(state, n_actions, ctx['bb']), dtype=np.float32)
    return obs, mask
