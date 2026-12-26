"""Download credited Wikimedia Commons food photographs for the demo menu."""
import hashlib
import json
import urllib.parse
import urllib.request
import urllib.error
import time
from pathlib import Path

FILES = {
    'pizza': 'Pizza Margherita 01.jpg',
    'cheeseburger': 'A cheeseburger.jpg',
    'vegetarian-thali': 'Veg indian thali.jpeg',
    'paneer-naan': 'Homemade Garlic Butter Naan with Paneer Curry.jpg',
    'hakka-noodles': 'Hakka Noodles.JPG',
    'chocolate-cake': 'ChocolateCake.jpg',
}
destination = Path('frontend/public/food')
destination.mkdir(parents=True, exist_ok=True)
credits = []
for name, title in FILES.items():
    filename = title.replace(' ', '_')
    digest = hashlib.md5(filename.encode()).hexdigest()
    encoded = urllib.parse.quote(filename)
    url = f'https://upload.wikimedia.org/wikipedia/commons/thumb/{digest[0]}/{digest[:2]}/{encoded}/960px-{encoded}'
    request = urllib.request.Request(url, headers={'User-Agent': 'TomatoLiveDemo/1.0 (food catalog)'} )
    target = destination / f'{name}.jpg'
    if target.exists():
        data = target.read_bytes()
    else:
        for attempt in range(5):
            try:
                with urllib.request.urlopen(request, timeout=45) as response:
                    data = response.read()
                break
            except urllib.error.HTTPError as error:
                if error.code != 429 or attempt == 4:
                    raise
                time.sleep(5 * (attempt + 1))
        time.sleep(3)
    if not data.startswith(b'\xff\xd8'):
        raise ValueError(f'Unexpected image format for {title}')
    target.write_bytes(data)
    credits.append({'file': f'{name}.jpg', 'title': title, 'source': 'https://commons.wikimedia.org/wiki/File:'+encoded})
    print('Downloaded', name)
(destination / 'expansion-credits.json').write_text(json.dumps(credits, indent=2), encoding='utf-8')
