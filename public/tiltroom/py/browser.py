import json

import numpy as np

from table import CFG, Session

SESSION = None
RNG = np.random.default_rng()
CHECKPOINT = 'v4-both-42261'
OBS_DIM = 256


def start(mode):
    global SESSION
    if OBS_DIM:
        CFG.OBS_DIM = int(OBS_DIM)
    SESSION = Session(mode, browser=True, checkpoint=CHECKPOINT, rng=RNG)
    SESSION.start_hand()
    return json.dumps(SESSION.snapshot())


def query():
    return json.dumps(SESSION.bot_query())


def apply_bot(action):
    ok, err = SESSION.apply_bot(int(action))
    if not ok:
        return json.dumps({'ok': False, 'error': err})
    return json.dumps(SESSION.snapshot())


def act(action):
    ok, err = SESSION.act(int(action))
    if not ok:
        return json.dumps({'ok': False, 'error': err})
    return json.dumps(SESSION.snapshot())


def next_hand():
    if SESSION is None or SESSION.phase != 'hand_over':
        return json.dumps({'ok': False, 'error': 'hand in play'})
    SESSION.start_hand()
    return json.dumps(SESSION.snapshot())


def phase():
    return '' if SESSION is None else SESSION.phase
