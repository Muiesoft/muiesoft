import warnings
from pokerkit import Automation, CheckingOrCalling, Folding, Mode, NoLimitTexasHoldem
import history

warnings.filterwarnings('ignore', message='There is no reason for this player to fold.')
warnings.filterwarnings('ignore', message='A card being dealt')

AUTOS = (
    Automation.ANTE_POSTING,
    Automation.BET_COLLECTION,
    Automation.BLIND_OR_STRADDLE_POSTING,
    Automation.CARD_BURNING,
    Automation.HOLE_CARDS_SHOWING_OR_MUCKING,
    Automation.HAND_KILLING,
    Automation.CHIPS_PUSHING,
    Automation.CHIPS_PULLING,
    Automation.RUNOUT_COUNT_SELECTION,
)
RANKS = '23456789TJQKA'
SUITS = 'shdc'
RANK_I = {r: i for i, r in enumerate(RANKS)}
SUIT_I = {s: i for i, s in enumerate(SUITS)}
LABELS = (
    'High card',
    'One pair',
    'Two pair',
    'Three of a kind',
    'Straight',
    'Flush',
    'Full house',
    'Four of a kind',
    'Straight flush',
)
LABEL_I = {n: i for i, n in enumerate(LABELS)}
FOLD, CALL, MINR, HALF, THREE_Q, POT, OVER, ALLIN = range(8)
N_ACTIONS = 8
MAX_PLAYERS = 6


def card_index(card):
    return RANK_I[card.rank.value] * 4 + SUIT_I[card.suit.value]


def make_deck(rng):
    deck = [r + s for r in RANKS for s in SUITS]
    rng.shuffle(deck)
    return deck


def board_cards(state):
    return list(state.get_board_cards(0))


def live_seats(stacks):
    return [i for i, s in enumerate(stacks) if s > 0]


def table_order(stacks, button):
    live = live_seats(stacks)
    n = len(stacks)
    if len(live) < 2:
        return live
    if len(live) == 2:
        btn = button if button in live else live[0]
        bb = live[0] if live[1] == btn else live[1]
        return [bb, btn]
    order = []
    seat = button
    for _ in range(n):
        seat = (seat + 1) % n
        if stacks[seat] > 0:
            order.append(seat)
    return order


def next_button(stacks, button):
    n = len(stacks)
    seat = button
    for _ in range(n):
        seat = (seat + 1) % n
        if stacks[seat] > 0:
            return seat
    return button


def make_state(stacks, sb, bb, tournament):
    n = len(stacks)
    blinds = (sb, bb) if n == 2 else (sb, bb) + (0,) * (n - 2)
    game = NoLimitTexasHoldem(
        AUTOS, True, 0, blinds, bb, mode=Mode.TOURNAMENT if tournament else Mode.CASH_GAME
    )
    return game(tuple(int(s) for s in stacks), n)


def clear_cache(state):
    state._mask_cache = None
    state._hand_labels = None


def deal_holes(state, deck, idx):
    while state.can_deal_hole():
        n = len(state.hole_dealing_statuses[state.hole_dealee_index])
        state.deal_hole(''.join(deck[idx:idx + n]))
        idx += n
    clear_cache(state)
    return idx


def deal_board(state, deck, idx):
    while state.can_deal_board():
        n = state.board_dealing_counts[0]
        state.deal_board(''.join(deck[idx:idx + n]))
        idx += n
    clear_cache(state)
    return idx


def to_call(state):
    i = state.actor_index
    return max(state.bets) - state.bets[i]


def raise_targets(state):
    i = state.actor_index
    match = max(state.bets)
    call_amt = match - state.bets[i]
    pot_after = state.total_pot_amount + call_amt
    mn = state.min_completion_betting_or_raising_to_amount
    mx = state.max_completion_betting_or_raising_to_amount
    raw = {
        MINR: mn,
        HALF: int(match + 0.5 * pot_after),
        THREE_Q: int(match + 0.75 * pot_after),
        POT: int(match + pot_after),
        OVER: int(match + 1.5 * pot_after),
        ALLIN: mx,
    }
    out = {}
    for a, v in raw.items():
        if v is None or mn is None or mx is None:
            out[a] = None
        else:
            out[a] = min(mx, max(mn, v))
    return out


def legal_mask(state, n_actions=N_ACTIONS, bb=100):
    key = (n_actions, bb, state.actor_index)
    cached = getattr(state, '_mask_cache', None)
    if cached is not None and cached[0] == key:
        return cached[1]
    mask = _legal_mask(state, n_actions, bb)
    state._mask_cache = (key, mask)
    return mask


def _legal_mask(state, n_actions=N_ACTIONS, bb=100):
    if n_actions == 13:
        from abstract import legal_mask as rich_mask
        return rich_mask(state, bb)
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
        targets = raise_targets(state)
        for a in (MINR, HALF, THREE_Q, POT, OVER, ALLIN):
            amt = targets[a]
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


def apply_action(state, action, n_actions=N_ACTIONS, bb=100):
    if n_actions == 13:
        from abstract import apply_action as rich_apply
        return rich_apply(state, action, bb)
    mask = legal_mask(state)
    illegal = action < 0 or action >= len(mask) or mask[action] == 0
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
        state.complete_bet_or_raise_to(raise_targets(state)[action])
    clear_cache(state)
    return illegal


def tracked_action(state, action, n_actions, bb):
    local = state.actor_index
    street = state.street_index
    stack, bet = state.stacks[local], state.bets[local]
    match = max(state.bets)
    pot = state.total_pot_amount
    first = len(state.operations)
    illegal = apply_action(state, action, n_actions, bb)
    op = state.operations[first]
    if isinstance(op, Folding):
        kind, amount = history.FOLD, 0
    elif isinstance(op, CheckingOrCalling):
        amount = op.amount
        kind = history.ALL_IN_CALL if amount == stack else history.CALL if amount else history.CHECK
    else:
        amount = op.amount - bet
        if amount == stack:
            kind = history.ALL_IN_RAISE if match else history.ALL_IN_BET
        else:
            kind = history.RAISE if match else history.BET
    return illegal, history.Move(local, kind, street, amount, pot, min(match - bet, stack))


def icm_equity(stacks, payouts):
    n = len(stacks)
    pays = list(payouts)[:n]
    while pays and not pays[-1]:
        pays.pop()
    eq = [0.0] * n
    chips = [max(0.0, float(s)) for s in stacks]
    if not pays or sum(chips) <= 0:
        return eq

    def rec(remain, place, prob):
        total = sum(chips[i] for i in remain)
        if total <= 0:
            share = pays[place] / len(remain)
            for i in remain:
                eq[i] += prob * share
            return
        for i in remain:
            if not chips[i]:
                continue
            chance = prob * (chips[i] / total)
            eq[i] += chance * pays[place]
            if place + 1 < len(pays) and chance:
                rec([j for j in remain if j != i], place + 1, chance)

    rec(list(range(n)), 0, 1.0)
    return eq


def record_busts(busts, before, stacks):
    busted = [s for s in range(len(stacks)) if before[s] > 0 and stacks[s] <= 0]
    busted.sort(key=lambda s: (before[s], s))
    batch = len(busts)
    busts.extend((s, before[s], batch) for s in busted)
    return busts


def rank_finish(stacks, busts):
    live = sorted(live_seats(stacks), key=lambda s: (-stacks[s], s))
    elim = []
    for item in reversed(list(busts)):
        elim.append(item[0] if isinstance(item, tuple) else item)
    return live + elim


def finish_payouts(order, payouts, stacks=None, busts=None):
    n = len(stacks) if stacks is not None else (max(order) + 1 if order else 0)
    out = [0.0] * n
    keys = []
    bust_map = {}
    if busts:
        for item in busts:
            if isinstance(item, tuple):
                bust_map[item[0]] = item[1:]
    for seat in order:
        if stacks is not None and stacks[seat] > 0:
            keys.append(('live', stacks[seat]))
        elif seat in bust_map:
            keys.append(('bust', bust_map[seat]))
        else:
            keys.append(('seat', seat))
    i = 0
    while i < len(order):
        j = i + 1
        while j < len(order) and keys[j] == keys[i]:
            j += 1
        prize = 0.0
        for place in range(i, j):
            if place < len(payouts):
                prize += payouts[place]
        share = prize / (j - i)
        for k in range(i, j):
            out[order[k]] = share
        i = j
    return out


def voluntary(state, action):
    if action == 0:
        return False
    if action == 1:
        return to_call(state) > 0
    return True


class Hand:
    def __init__(self, stacks, button, sb, bb, tournament, deck):
        self.stacks0 = list(stacks)
        self.button = button
        self.sb = sb
        self.bb = bb
        self.tournament = tournament
        self.deck = deck
        self.order = table_order(stacks, button)
        local_stacks = [int(stacks[s]) for s in self.order]
        self.state = make_state(local_stacks, sb, bb, tournament)
        self.idx = deal_holes(self.state, deck, 0)
        self.illegal = 0
        self.raises = 0
        self.guard = 0
        self.last_move = None
        self.last_local = None
        self.last_street = 0
        self.last_amount = 0.0
        self.last_pot = 0.0
        self.advance()

    def done(self):
        return not self.state.status

    def actor(self):
        if self.done() or self.state.actor_index is None:
            return None
        local = self.state.actor_index
        return local, self.order[local]

    def advance(self):
        while self.state.status and self.guard < 400:
            self.guard += 1
            if self.state.can_deal_board():
                self.idx = deal_board(self.state, self.deck, self.idx)
                continue
            if self.state.can_burn_card():
                self.state.burn_card()
                clear_cache(self.state)
                continue
            if self.state.can_select_runout_count():
                self.state.select_runout_count(1)
                clear_cache(self.state)
                continue
            if self.state.actor_index is None:
                raise RuntimeError('hand stalled')
            return
        if self.state.status:
            raise RuntimeError('hand did not finish')

    def apply(self, action, n_act):
        illegal, self.last_move = tracked_action(self.state, action, n_act, self.bb)
        self.last_local, _, self.last_street, self.last_amount, self.last_pot, call = self.last_move
        self.raises += self.last_amount > call
        self.illegal += int(illegal)
        self.advance()
        return self.illegal

    def outcome(self):
        new_stacks = list(self.stacks0)
        payoffs = [0] * len(self.stacks0)
        for local, seat in enumerate(self.order):
            new_stacks[seat] = int(self.state.stacks[local])
            payoffs[seat] = int(self.state.payoffs[local])
        return new_stacks, payoffs, self.illegal, self.order


def run_hand(stacks, button, sb, bb, tournament, deck, choose, hist=None):
    hand = Hand(stacks, button, sb, bb, tournament, deck)
    while not hand.done():
        local, seat = hand.actor()
        got = choose(hand.state, local, seat, hand.order, hand.raises)
        if isinstance(got, tuple):
            action, n_act = int(got[0]), int(got[1])
        else:
            action, n_act = int(got), N_ACTIONS
        hand.apply(action, n_act)
        if hist is not None:
            history.note_hand(hist, hand, seat, action)
    return hand.outcome()
