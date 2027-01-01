from types import SimpleNamespace

import numpy as np
from pokerkit import ChipsPulling, StandardHighHand

from abstract import N_ACTIONS as RICH_ACTIONS
from abstract import map_legacy
from abstract import raise_targets as rich_targets
from encode import OBS_DIM, encode
from engine import (
    N_ACTIONS,
    board_cards,
    clear_cache,
    icm_equity,
    legal_mask,
    live_seats,
    make_deck,
    make_state,
    next_button,
    rank_finish,
    record_busts,
    table_order,
    tracked_action,
)
from history import CHECK, FOLD, append_move, empty_history

HERO = 0
LABELS = (
    'Fold', 'Call', 'Min', '2 BB', '2.5 BB', '3 BB', '4 BB',
    '33%', 'Half', '3/4', 'Pot', 'Over', 'All-in',
)
NAMES_HU = ('You', 'Sploink')
NAMES_SIX = ('You', 'Sploink', 'Crudnak', 'Mungwax', 'Phlegzo', 'Gristak')
CFG = SimpleNamespace(
    HU_SB=50,
    HU_BB=100,
    HU_STACK=10000,
    SIX_STACK=5000,
    N_PLAYERS=6,
    HANDS_PER_LEVEL=8,
    MAX_HANDS=120,
    BLIND_SCHEDULE=(
        (50, 100), (75, 150), (100, 200), (150, 300), (200, 400), (300, 600),
        (400, 800), (600, 1200), (800, 1600), (1000, 2000),
    ),
    PAYOUTS=(0.65, 0.35),
    OBS_DIM=OBS_DIM,
)
RNG = np.random.default_rng()


def card_code(card):
    return card.rank.value + card.suit.value


def hu_ctx(cfg):
    return {
        'bb': cfg.HU_BB,
        'start_stack': cfg.HU_STACK,
        'tournament': False,
        'n_live': 2,
        'stats': {},
        'obs_dim': int(getattr(cfg, 'OBS_DIM', 179)),
    }


def blind_level(hand_i, cfg):
    lvl = min(hand_i // cfg.HANDS_PER_LEVEL, len(cfg.BLIND_SCHEDULE) - 1)
    return cfg.BLIND_SCHEDULE[lvl], lvl


def six_ctx(cfg, stacks, hand_i, lvl, bb, icm, stats, order, hist, seat):
    return {
        'bb': bb,
        'start_stack': cfg.SIX_STACK,
        'tournament': True,
        'hand_frac': hand_i / max(int(cfg.MAX_HANDS), 1),
        'level_frac': lvl / max(len(cfg.BLIND_SCHEDULE) - 1, 1),
        'icm': icm[seat],
        'payout0': cfg.PAYOUTS[0],
        'payout1': cfg.PAYOUTS[1],
        'n_live': len(live_seats(stacks)),
        'stats': {i: (stats[order[i]], 0.0, 0.0) for i in range(len(order))},
        'hist': hist,
        'obs_dim': int(getattr(cfg, 'OBS_DIM', 179)),
    }


def begin_hand(agents):
    for agent in agents:
        start = getattr(agent, 'start_hand', None)
        if start is not None:
            start()


def agent_n_actions(agent):
    return int(getattr(agent, 'n_actions', 8))


def hand_name(codes, board):
    if len(codes) != 2 or len(board) < 3:
        return ''
    try:
        return StandardHighHand.from_game(''.join(codes), ''.join(board)).entry.label.value
    except Exception:
        return ''


def is_royal(codes, board):
    if hand_name(codes, board) != 'Straight flush':
        return False
    cards = set(list(codes) + list(board))
    return any({r + s for r in 'TJQKA'} <= cards for s in 'shdc')


class Session:
    def __init__(self, mode, agents=None, checkpoint=None, rng=None, browser=False):
        self.mode = mode
        self.checkpoint = checkpoint
        self.browser = browser
        self.rng = RNG if rng is None else rng
        self.six = mode == 'six'
        self.n = CFG.N_PLAYERS if self.six else 2
        self.names = NAMES_SIX if self.six else NAMES_HU
        start = CFG.SIX_STACK if self.six else CFG.HU_STACK
        self.stacks = [start] * self.n
        self.button = self.n - 1
        self.hand_i = 0
        self.busts = []
        self.stats = {s: 0.0 for s in range(self.n)}
        self.played = {s: 0 for s in range(self.n)}
        self.vpip = {s: 0 for s in range(self.n)}
        self.before = list(self.stacks)
        self.icm = icm_equity(self.stacks, CFG.PAYOUTS) if self.six else [0.0] * self.n
        self.agents = agents if agents is not None else [None] * self.n
        self.phase = 'idle'
        self.state = None
        self.order = []
        self.deck = []
        self.idx = 0
        self.hist = empty_history()
        self.raises = 0
        self.holes = [[] for _ in range(self.n)]
        self.folded = set()
        self.revealed = set()
        self.board = []
        self.sb = CFG.HU_SB
        self.bb = CFG.HU_BB
        self.level = 0
        self.payoffs = [0] * self.n
        self.winners = []
        self.events = []
        self.last_pot = 0

    def live(self):
        return live_seats(self.stacks)

    def over(self):
        live = self.live()
        if self.six:
            return len(live) <= 1
        return min(self.stacks) <= 0

    def ctx(self):
        if not self.six:
            ctx = hu_ctx(CFG)
            ctx['hist'] = self.hist
            return ctx
        actor = None if self.state is None or self.state.actor_index is None else self.order[self.state.actor_index]
        seat = 0 if actor is None else actor
        return six_ctx(CFG, self.stacks, self.hand_i, self.level, self.bb, self.icm, self.stats, self.order, self.hist, seat)

    def local_of(self, seat):
        return self.order.index(seat)

    def start_hand(self):
        if self.over():
            self.phase = 'game_over'
            return
        if self.hand_i and not self.six:
            self.button = 1 - self.button
        if self.six:
            (self.sb, self.bb), self.level = blind_level(self.hand_i, CFG)
        else:
            self.sb, self.bb, self.level = CFG.HU_SB, CFG.HU_BB, 0
        self.before = list(self.stacks)
        self.order = table_order(self.stacks, self.button)
        self.vpip = {s: 0 for s in self.order}
        local_stacks = [int(self.stacks[s]) for s in self.order]
        self.state = make_state(local_stacks, self.sb, self.bb, self.six)
        self.deck = make_deck(self.rng)
        self.idx = 0
        self.hist = empty_history()
        self.raises = 0
        self.holes = [[] for _ in range(self.n)]
        self.folded = set()
        self.revealed = {HERO}
        self.board = []
        self.payoffs = [0] * self.n
        self.winners = []
        self.events = []
        begin_hand([a for a in self.agents if a is not None])
        for local, seat in enumerate(self.order):
            posted = int(self.state.bets[local])
            if posted:
                kind = 'bb' if posted >= self.bb else 'sb'
                self.events.append({'type': 'blind', 'seat': seat, 'amount': posted, 'kind': kind})
        while self.state.can_deal_hole():
            local = self.state.hole_dealee_index
            n = len(self.state.hole_dealing_statuses[local])
            self.state.deal_hole(''.join(self.deck[self.idx:self.idx + n]))
            self.idx += n
            seat = self.order[local]
            self.holes[seat] = [card_code(c) for c in self.state.hole_cards[local]]
            shown = list(self.holes[seat]) if seat == HERO else ['??', '??']
            self.events.append({'type': 'deal', 'seat': seat, 'cards': shown})
        self.last_pot = int(self.state.total_pot_amount)
        self.phase = 'acting'
        self.advance()

    def board_codes(self):
        if self.state is None:
            return list(self.board)
        return [card_code(c) for c in board_cards(self.state)]

    def current_pot(self):
        if self.state.status:
            return int(self.state.total_pot_amount)
        return sum(op.amount for op in self.state.operations if isinstance(op, ChipsPulling))

    def deal_street(self):
        n = self.state.board_dealing_counts[0]
        before = len(self.board_codes())
        self.state.deal_board(''.join(self.deck[self.idx:self.idx + n]))
        clear_cache(self.state)
        self.idx += n
        cards = self.board_codes()
        self.board = cards
        street = 1 if len(cards) == 3 else 2 if len(cards) == 4 else 3
        self.events.append({'type': 'board', 'cards': cards[before:], 'board': cards, 'street': street})
        self.last_pot = self.current_pot()

    def apply_seat(self, seat, action, n_act):
        bet_before = self.state.bets[self.state.actor_index]
        _, move = tracked_action(self.state, action, n_act, self.bb)
        append_move(self.hist, move)
        if move.kind == FOLD:
            self.folded.add(seat)
        if move.street == 0 and move.amount:
            self.vpip[seat] = 1
        self.raises += move.amount > move.call
        label = 'Check' if move.kind == CHECK else LABELS[action if n_act == RICH_ACTIONS else map_legacy(action)]
        self.last_pot = self.current_pot()
        self.events.append({
            'type': 'action',
            'seat': seat,
            'action': int(action),
            'label': label,
            'amount': bet_before + move.amount,
            'put': move.amount,
            'pot': int(self.last_pot),
        })

    def bot_query(self):
        local = self.state.actor_index
        ctx = dict(self.ctx())
        ctx['raises'] = min(self.raises, 8) / 8.0
        ctx['n_actions'] = N_ACTIONS
        ctx['obs_dim'] = int(CFG.OBS_DIM)
        obs, mask = encode(self.state, local, ctx)
        greedy = self.mode == 'hu'
        return {
            'obs': obs.astype(np.float32).tolist(),
            'mask': mask.astype(np.float32).tolist(),
            'greedy': greedy,
            'draw': -1.0 if greedy else float(self.rng.random()),
        }

    def apply_bot(self, action):
        if self.phase != 'bot' or self.state is None or self.state.actor_index is None:
            return False, 'not bot turn'
        local = self.state.actor_index
        seat = self.order[local]
        if seat == HERO:
            return False, 'not bot turn'
        self.apply_seat(seat, int(action), N_ACTIONS)
        self.advance()
        return True, None

    def advance(self):
        guard = 0
        while self.state.status and guard < 400:
            guard += 1
            if self.state.can_deal_board():
                self.deal_street()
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
                if self.state.status:
                    raise RuntimeError('hand stalled')
                break
            local = self.state.actor_index
            seat = self.order[local]
            if seat == HERO:
                self.phase = 'acting'
                return
            if self.browser:
                self.phase = 'bot'
                return
            agent = self.agents[seat]
            action, _ = agent.act(self.state, local, seat, self.order, self.raises, self.ctx())
            self.apply_seat(seat, int(action), agent_n_actions(agent))
        self.finish_hand()

    def finish_hand(self):
        new_stacks = list(self.stacks)
        payoffs = [0] * self.n
        if self.state is not None:
            for local, seat in enumerate(self.order):
                new_stacks[seat] = int(self.state.stacks[local])
                payoffs[seat] = int(self.state.payoffs[local])
        busted = [s for s in range(self.n) if self.stacks[s] > 0 and new_stacks[s] <= 0]
        live = [s for s in range(self.n) if self.before[s] > 0]
        self.stacks = new_stacks
        self.payoffs = payoffs
        if self.six:
            for seat in live:
                self.played[seat] += 1
                self.stats[seat] = ((self.stats[seat] * (self.played[seat] - 1)) + self.vpip[seat]) / self.played[seat]
            record_busts(self.busts, self.before, self.stacks)
            self.icm = icm_equity(self.stacks, CFG.PAYOUTS)
            self.button = next_button(self.stacks, self.button)
        self.winners = [s for s, p in enumerate(payoffs) if p > 0]
        self.board = self.board_codes()
        shown = [s for s in self.order if self.holes[s] and s not in self.folded]
        if len(shown) >= 2:
            reveals = []
            for seat in shown:
                self.revealed.add(seat)
                reveals.append({
                    'seat': seat,
                    'cards': self.holes[seat],
                    'hand': hand_name(self.holes[seat], self.board),
                    'royal': is_royal(self.holes[seat], self.board),
                })
            self.events.append({'type': 'showdown', 'reveals': reveals})
        win_hand = ''
        royal = False
        if self.winners:
            win_hand = hand_name(self.holes[self.winners[0]], self.board)
            royal = is_royal(self.holes[self.winners[0]], self.board)
        self.events.append({
            'type': 'result',
            'payoffs': list(self.payoffs),
            'stacks': list(self.stacks),
            'winners': list(self.winners),
            'pot': self.last_pot,
            'hand': win_hand,
            'royal': royal,
            'fold_win': len(shown) < 2,
            'busted': busted,
        })
        if not self.six:
            for seat in busted:
                if seat not in self.busts:
                    self.busts.append(seat)
        self.hand_i += 1
        if self.over():
            self.phase = 'game_over'
            order = rank_finish(self.stacks, self.busts) if self.six else (
                [0, 1] if self.stacks[0] > self.stacks[1] else [1, 0]
            )
            self.events.append({
                'type': 'game_over',
                'winner': order[0],
                'order': order,
                'stacks': list(self.stacks),
            })
        else:
            self.phase = 'hand_over'
        self.state = None

    def act(self, action):
        if self.phase != 'acting' or self.state is None or self.state.actor_index is None:
            return False, 'not your turn'
        local = self.state.actor_index
        if self.order[local] != HERO:
            return False, 'not your turn'
        mask = legal_mask(self.state, RICH_ACTIONS, self.bb)
        if action < 0 or action >= len(mask) or not mask[action]:
            return False, 'illegal'
        self.events = []
        self.apply_seat(HERO, int(action), RICH_ACTIONS)
        self.advance()
        return True, None

    def snapshot(self):
        board = self.board_codes()
        button = self.order[-1] if self.order else self.button
        pot = int(self.state.total_pot_amount) if self.state is not None else 0
        actor = None
        bets = [0] * self.n
        live_hand = [False] * self.n
        stacks_now = list(self.stacks)
        if self.state is not None:
            if self.state.actor_index is not None:
                actor = self.order[self.state.actor_index]
            for local, seat in enumerate(self.order):
                bets[seat] = int(self.state.bets[local])
                stacks_now[seat] = int(self.state.stacks[local])
                live_hand[seat] = bool(self.state.statuses[local])
        seats = []
        for seat in range(self.n):
            cards = []
            if self.holes[seat]:
                if seat in self.revealed or self.phase in ('hand_over', 'game_over') and seat in self.revealed:
                    cards = list(self.holes[seat])
                elif seat == HERO:
                    cards = list(self.holes[seat])
                else:
                    cards = ['??', '??']
            seats.append({
                'seat': seat,
                'name': self.names[seat],
                'stack': stacks_now[seat],
                'bet': bets[seat],
                'cards': cards,
                'folded': seat in self.folded,
                'out': self.stacks[seat] <= 0 and not live_hand[seat],
                'acting': actor == seat,
                'dealer': seat == button,
                'hero': seat == HERO,
                'winner': seat in self.winners and self.phase in ('hand_over', 'game_over'),
            })
        legal = []
        call_amt = 0
        if self.phase == 'acting' and self.state is not None and actor == HERO:
            local = self.local_of(HERO)
            call_amt = int(max(self.state.bets) - self.state.bets[local])
            mask = legal_mask(self.state, RICH_ACTIONS, self.bb)
            targets = rich_targets(self.state, self.bb)
            for i, ok in enumerate(mask):
                if not ok:
                    continue
                amount = 0
                if i == 1:
                    amount = call_amt
                elif i >= 2:
                    amount = int(targets.get(i) or 0)
                label = 'Check' if i == 1 and call_amt == 0 else 'Call' if i == 1 else LABELS[i]
                legal.append({'action': i, 'label': label, 'amount': amount})
        game = None
        if self.phase == 'game_over':
            order = rank_finish(self.stacks, self.busts) if self.six else (
                [0, 1] if self.stacks[0] >= self.stacks[1] else [1, 0]
            )
            game = {'winner': order[0], 'order': order, 'hero_won': order[0] == HERO}
        return {
            'ok': True,
            'mode': self.mode,
            'checkpoint': self.checkpoint,
            'phase': self.phase,
            'hand': self.hand_i + (0 if self.phase in ('hand_over', 'game_over') else 1),
            'button': button,
            'sb': self.sb,
            'bb': self.bb,
            'level': self.level + 1,
            'pot': pot,
            'board': board,
            'to_call': call_amt,
            'actor': actor,
            'hero_made': hand_name(self.holes[HERO], board) if self.holes[HERO] else '',
            'seats': seats,
            'legal': legal,
            'payoffs': list(self.payoffs),
            'winners': list(self.winners),
            'events': list(self.events),
            'game': game,
            'n': self.n,
        }
