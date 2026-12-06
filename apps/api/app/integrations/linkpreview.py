"""N2: product preview from a shop link (JSON-LD, Open Graph, <title>).

Constitution 4.6: only http(s), only public IPs (checked again on every
redirect), at most 3 redirects, 2 MB, 5 seconds.
"""

from __future__ import annotations

import ipaddress
from html import unescape
import json
import re
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import httpx

MAX_BYTES = 2 * 1024 * 1024
MAX_REDIRECTS = 3
TIMEOUT = 5.0
UA = "Mozilla/5.0 (compatible; SantaMatchPreview/1.0)"


class UnsafeUrl(ValueError):
    pass


def _public(host: str) -> bool:
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return False
    if not infos:
        return False
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if not ip.is_global or ip.is_multicast:
            return False
    return True


def check_url(url: str) -> str:
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise UnsafeUrl("Нужна ссылка http или https")
    if p.username or p.password:
        raise UnsafeUrl("Ссылка с логином не поддерживается")
    try:  # literal IPs are checked without DNS
        ip = ipaddress.ip_address(p.hostname)
        if not ip.is_global:
            raise UnsafeUrl("Эта ссылка недоступна")
    except ValueError:
        if not _public(p.hostname):
            raise UnsafeUrl("Эта ссылка недоступна")
    return url


class _Meta(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.ld: list[str] = []
        self.title = ""
        self._in_ld = False
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            key = (a.get("property") or a.get("name") or a.get("itemprop") or "").lower()
            if key and "content" in a and key not in self.meta:
                self.meta[key] = a["content"].strip()
        elif tag == "script" and a.get("type", "").lower() == "application/ld+json":
            self._in_ld = True
            self.ld.append("")
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        if tag == "script":
            self._in_ld = False
        elif tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_ld:
            self.ld[-1] += data
        elif self._in_title and len(self.title) < 300:
            self.title += data


def _num(v) -> int | None:
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return int(v)
    s = re.sub(r"[^\d.,]", "", str(v)).replace(",", ".")
    if s.count(".") > 1:  # 12.990.00 style thousands
        head, _, tail = s.rpartition(".")
        s = head.replace(".", "") + "." + tail
    try:
        return int(float(s))
    except ValueError:
        return None


def _walk_ld(node):
    if isinstance(node, list):
        for n in node:
            yield from _walk_ld(n)
    elif isinstance(node, dict):
        yield node
        for key in ("@graph", "mainEntity", "itemListElement"):
            if key in node:
                yield from _walk_ld(node[key])


def parse_html(html: str, base_url: str) -> dict:
    p = _Meta()
    try:
        p.feed(html)
    except Exception:  # noqa: S110  malformed HTML: keep whatever was parsed before the error
        pass
    out: dict = {"title": None, "price": None, "currency": None, "image_url": None,
                 "site": urlparse(base_url).hostname}
    for raw in p.ld:
        try:
            data = json.loads(raw.strip())
        except ValueError:
            continue
        for node in _walk_ld(data):
            types = node.get("@type")
            types = types if isinstance(types, list) else [types]
            if "Product" not in types:
                continue
            out["title"] = out["title"] or node.get("name")
            img = node.get("image")
            if isinstance(img, list):
                img = img[0] if img else None
            if isinstance(img, dict):
                img = img.get("url")
            out["image_url"] = out["image_url"] or img
            offers = node.get("offers")
            for o in (offers if isinstance(offers, list) else [offers]):
                if isinstance(o, dict):
                    price = _num(o.get("price") or o.get("lowPrice"))
                    if price is not None and out["price"] is None:
                        out["price"], out["currency"] = price, o.get("priceCurrency")
    m = p.meta
    out["title"] = out["title"] or m.get("og:title") or m.get("twitter:title") or (p.title.strip() or None)
    out["image_url"] = out["image_url"] or m.get("og:image") or m.get("twitter:image")
    if out["price"] is None:
        for key in ("product:price:amount", "og:price:amount", "price"):
            if _num(m.get(key)) is not None:
                out["price"] = _num(m.get(key))
                out["currency"] = m.get("product:price:currency") or m.get("og:price:currency") or m.get("pricecurrency")
                break
    if out["image_url"]:
        out["image_url"] = urljoin(base_url, out["image_url"])
        if not out["image_url"].startswith(("http://", "https://")):
            out["image_url"] = None
    if out["title"]:
        out["title"] = re.sub(r"\s+", " ", unescape(str(out["title"]))).strip()[:200]  # JSON-LD keeps entities like &#43;
    if out["currency"]:
        out["currency"] = str(out["currency"]).upper()[:3]
    return out


def fetch(url: str) -> dict:
    """Raises UnsafeUrl for forbidden targets. Network problems give empty fields."""
    empty = {"title": None, "price": None, "currency": None, "image_url": None, "site": urlparse(url).hostname}
    current = check_url(url)
    with httpx.Client(timeout=TIMEOUT, follow_redirects=False, headers={"User-Agent": UA,
                                                                        "Accept": "text/html"}) as client:
        for _ in range(MAX_REDIRECTS + 1):
            try:
                with client.stream("GET", current) as r:
                    if r.is_redirect:
                        current = check_url(urljoin(current, r.headers.get("location", "")))
                        continue
                    if r.status_code >= 400 or "html" not in r.headers.get("content-type", ""):
                        return empty
                    body = b""
                    for chunk in r.iter_bytes():
                        body += chunk
                        if len(body) > MAX_BYTES:
                            break
                    html = body[:MAX_BYTES].decode(r.encoding or "utf-8", errors="replace")
                    return parse_html(html, current)
            except httpx.HTTPError:
                return empty
    return empty
