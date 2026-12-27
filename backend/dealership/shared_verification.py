"""Shared email verification for contributors running separate localhost copies."""

import json
import re
from urllib.error import URLError
from urllib.request import Request, urlopen

from django.conf import settings


def call_service(action, email, challenge, code=None):
    deployment = settings.VERIFICATION_DEPLOYMENT
    if not re.fullmatch(r'[a-zA-Z0-9_-]+', deployment):
        return 'unavailable'
    payload = {'action': action, 'email': email, 'challenge': challenge}
    if code is not None:
        payload['code'] = code
    request = Request(
        f'https://script.google.com/macros/s/{deployment}/exec',
        data=json.dumps(payload).encode(),
        headers={'Content-Type': 'application/json'},
    )
    try:
        with urlopen(request, timeout=15) as response:
            result = json.loads(response.read(2048))
    except (OSError, URLError, ValueError):
        return 'unavailable'
    return result.get('status') if isinstance(result, dict) else 'unavailable'
