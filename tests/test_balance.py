import importlib.util
import pathlib
import unittest
from unittest.mock import patch

path = pathlib.Path(__file__).parents[1] / 'dashboard' / 'plugin_api.py'

def load():
    if not path.is_file():
        raise AssertionError('DeepSeek backend is not implemented')
    spec = importlib.util.spec_from_file_location('gpt_status_api', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

class BalanceTests(unittest.TestCase):
    def test_extracts_only_valid_currency_amounts_including_zero(self):
        m = load()
        result = m.parse_balance({'balance_infos': [
            {'currency':'CNY','total_balance':'3.06','private':'no'},
            {'currency':'USD','total_balance':'0.00'},
            {'currency':'EUR','total_balance':'100'},
            {'currency':'USD','total_balance':'oops'}]})
        self.assertEqual(result, {'state':'ok','balances':[{'currency':'CNY','amount':'3.06'}, {'currency':'USD','amount':'0.00'}]})

    def test_missing_key_does_not_make_request(self):
        m = load()
        with patch.object(m, 'get_secret', return_value=None), patch.object(m.httpx, 'get') as get:
            self.assertEqual(m.deepseek_balance(), {'state':'not_configured'})
            get.assert_not_called()

    def test_errors_do_not_echo_request_or_key(self):
        m = load()
        with patch.object(m, 'get_secret', return_value='test-token'), patch.object(m.httpx, 'get', side_effect=m.httpx.ConnectError('test-token')) as get:
            self.assertEqual(m.deepseek_balance(), {'state':'unavailable'})
            self.assertEqual(get.call_args.args[0], 'https://api.deepseek.com/user/balance')
            self.assertFalse(get.call_args.kwargs['follow_redirects'])
