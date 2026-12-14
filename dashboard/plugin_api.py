"""Read-only provider balance, in the gateway's authenticated profile scope."""
import re

import httpx
from fastapi import APIRouter
from agent.secret_scope import get_secret

router = APIRouter()
AMOUNT = re.compile(r"[0-9]{1,15}(?:\.[0-9]{1,8})?")


def parse_balance(data):
    rows = data.get('balance_infos') if isinstance(data, dict) else None
    balances = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        currency, amount = row.get('currency'), row.get('total_balance')
        if currency in ('CNY', 'USD') and isinstance(amount, str) and AMOUNT.fullmatch(amount):
            balances[currency] = {'currency': currency, 'amount': amount}
    return {'state': 'ok', 'balances': list(balances.values())} if balances else {'state': 'unavailable'}


@router.get('/deepseek-balance')
def deepseek_balance():
    try:
        key = (get_secret('DEEPSEEK_API_KEY') or '').strip()
    except RuntimeError:
        return {'state': 'unavailable'}
    if not key:
        return {'state': 'not_configured'}
    try:
        response = httpx.get('https://api.deepseek.com/user/balance',
            headers={'Authorization': f'Bearer {key}', 'Accept': 'application/json'},
            timeout=8, follow_redirects=False)
        response.raise_for_status()
        return parse_balance(response.json())
    except (httpx.HTTPError, ValueError):
        return {'state': 'unavailable'}
