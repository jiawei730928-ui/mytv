# coding=utf-8
# !/usr/bin/python

"""

作者 丢丢喵 🚓 内容均从互联网收集而来 仅供交流学习使用 版权归原创者所有 如侵犯了您的权益 请通知作者 将及时删除侵权内容
                    ====================Diudiumiao====================

"""

from Crypto.Util.Padding import unpad
from Crypto.Util.Padding import pad
from urllib.parse import unquote
from Crypto.Cipher import ARC4
from urllib.parse import quote
from base.spider import Spider
from Crypto.Cipher import AES
from datetime import datetime
from bs4 import BeautifulSoup
from base64 import b64decode
import urllib.request
import urllib.parse
import datetime
import binascii
import requests
import random
import base64
import html
import json
import time
import sys
import re
import os

sys.path.append('..')

headerz = {
    'sec-ch-ua': '"Microsoft Edge";v="129", "Not=A?Brand";v="8", "Chromium";v="129"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'Upgrade-Insecure-Requests': '1',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-User': '?1',
    'Sec-Fetch-Dest': 'document',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Accept-Encoding': 'gzip, deflate'
          }

xurl = "https://rb.huaduys.org"

# Cookie 改為 init 階段按需取得，避免離線/站點故障時匯入模組就崩潰。

headerx = {
    "Host": "rb.huaduys.org",
    "Connection": "keep-alive",
    "sec-ch-ua": '"Microsoft Edge";v="129", "Not=A?Brand";v="8", "Chromium";v="129"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "Upgrade-Insecure-Requests": "1",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
    "Sec-Fetch-Site": "same-origin",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Dest": "document",
    "Referer": "https://rb.huaduys.org/",
    "Accept-Language": "zh-CN,zh;q=0.9",
    "Cookie": "",
    "Accept-Encoding": "gzip, deflate"
          }

headers = {
    'User-Agent': 'Linux; Android 12; Pixel 3 XL) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/98.0.4758.101 Mobile Safari/537.36'
          }

class Spider(Spider):
    global xurl
    global headerx
    global headers

    def getName(self):
        return "首页"

    def init(self, extend):
        # 站點 Cookie 不影響 PY 模組載入；取得失敗時保留現有標頭供後續重試。
        try:
            response = requests.get(xurl, headers=headerz, timeout=10)
            cookies = response.cookies.get_dict()
            session = cookies.get('server_name_session')
            extras = [(k, v) for k, v in cookies.items() if k != 'server_name_session']
            parts = ([f'{extras[0][0]}={extras[0][1]}'] if extras else [])
            if session:
                parts.append('server_name_session=' + session)
            if parts:
                headerx['Cookie'] = '; '.join(parts)
        except requests.RequestException:
            pass

    def isVideoFormat(self, url):
        pass

    def manualVideoCheck(self):
        pass

    def extract_middle_text(self, text, start_str, end_str, pl, start_index1: str = '', end_index2: str = ''):
        if pl == 3:
            plx = []
            while True:
                start_index = text.find(start_str)
                if start_index == -1:
                    break
                end_index = text.find(end_str, start_index + len(start_str))
                if end_index == -1:
                    break
                middle_text = text[start_index + len(start_str):end_index]
                plx.append(middle_text)
                text = text.replace(start_str + middle_text + end_str, '')
            if len(plx) > 0:
                purl = ''
                for i in range(len(plx)):
                    matches = re.findall(start_index1, plx[i])
                    output = ""
                    for match in matches:
                        match3 = re.search(r'(?:^|[^0-9])(\d+)(?:[^0-9]|$)', match[1])
                        if match3:
                            number = match3.group(1)
                        else:
                            number = 0
                        if 'http' not in match[0]:
                            output += f"#{match[1]}${number}{xurl}{match[0]}"
                        else:
                            output += f"#{match[1]}${number}{match[0]}"
                    output = output[1:]
                    purl = purl + output + "$$$"
                purl = purl[:-3]
                return purl
            else:
                return ""
        else:
            start_index = text.find(start_str)
            if start_index == -1:
                return ""
            end_index = text.find(end_str, start_index + len(start_str))
            if end_index == -1:
                return ""

        if pl == 0:
            middle_text = text[start_index + len(start_str):end_index]
            return middle_text.replace("\\", "")

        if pl == 1:
            middle_text = text[start_index + len(start_str):end_index]
            matches = re.findall(start_index1, middle_text)
            if matches:
                jg = ' '.join(matches)
                return jg

        if pl == 2:
            middle_text = text[start_index + len(start_str):end_index]
            matches = re.findall(start_index1, middle_text)
            if matches:
                new_list = [f'{item}' for item in matches]
                jg = '$$$'.join(new_list)
                return jg

    def parse_videos_from_doc(self, doc, xurl):
        videos = []

        skip_names = ["广告点赞"]

        soups = doc.find_all('ul', class_="stui-vodlist clearfix")

        for soup in soups:
            vods = soup.find_all('li')

            for vod in vods:

                remarks = vod.find('a', class_="stui-vodlist__thumb picture w-thumb img-shadow")
                remark = remarks.text.strip() + "点赞"
                if remark in skip_names:
                    continue

                names = vod.find('h4', class_="title text-overflow")
                name = names.text.strip()

                id = names.find('a')['href']

                pic = vod.find('img')['data-original']
                if 'http' not in pic:
                    pic = xurl + pic

                video = {
                    "vod_id": id,
                    "vod_name": name,
                    "vod_pic": pic,
                    "vod_remarks": '集多▶️' + remark
                        }
                videos.append(video)

        return videos

    def homeContent(self, filter):
        result = {"class": []}

        detail = requests.get(url=xurl, headers=headerx)
        detail.encoding = "utf-8"
        res = detail.text
        doc = BeautifulSoup(res, "lxml")

        soups = doc.find_all('ul', class_="stui-header__menu type-slide")

        for soup in soups:
            vods = soup.find_all('li')

            for vod in vods:

                name = vod.text.strip()
                skip_names = ["首页", "发布页", "免费VPN下载"]
                if name in skip_names:
                    continue

                id1 = vod.find('a')['href']
                fenge = id1.split(".html")
                id = f"{fenge[0]}-----------.html"
                id = id.replace('vodtype', 'vodshow')

                result["class"].append({"type_id": id, "type_name": "集多🌠" + name})

        return result

    def homeVideoContent(self):
        videos = []

        detail = requests.get(url=xurl, headers=headerx)
        detail.encoding = "utf-8"
        res = detail.text
        doc = BeautifulSoup(res, "lxml")
        videos = self.parse_videos_from_doc(doc, xurl)

        result = {'list': videos}
        return result

    def categoryContent(self, cid, pg, filter, ext):
        result = {}
        videos = []

        if pg:
            page = int(pg)
        else:
            page = 1

        fenge = cid.split("---.html")
        url = f'{xurl}{fenge[0]}{str(page)}---.html'
        detail = requests.get(url=url, headers=headerx)
        detail.encoding = "utf-8"
        res = detail.text
        doc = BeautifulSoup(res, "lxml")
        videos = self.parse_videos_from_doc(doc, xurl)

        result = {'list': videos}
        result['page'] = pg
        result['pagecount'] = 1
        result['limit'] = 90
        result['total'] = len(videos)
        return result

    def detailContent(self, ids):
        did = ids[0]
        result = {}
        videos = []
        xianlu = ''
        bofang = ''

        if not str(did).startswith(('http://', 'https://')):
            did = urllib.parse.urljoin(xurl.rstrip('/') + '/', str(did))

        res = requests.get(url=did, headers=headerx)
        res.encoding = "utf-8"
        res = res.text
        res = html.unescape(res)


        content = '集多🎉为您介绍剧情📢' + self.extract_middle_text(res, '标题：', '</span>', 1, 'alt="(.*?)">')

        director = self.extract_middle_text(res, '分类：', '</p>', 1, 'target=".*?">(.*?)</a>')

        actor = self.extract_middle_text(res, '演员：', '</span>', 1, 'target=".*?">(.*?)</a>')

        remarks = self.extract_middle_text(res, '类别：', '</li>', 1, 'target=".*?">(.*?)</a>')

        year = self.extract_middle_text(res, '日期：', 'p>', 1, '</strong>(.*?)<')

        area = self.extract_middle_text(res, '时长：', 'p>', 1, '</strong>(.*?)<')

        id = self.extract_middle_text(res, 'class="btn btn-primary" href="', '"', 0)
        if id and not str(id).startswith(('http://', 'https://')):
            id = urllib.parse.urljoin(xurl.rstrip('/') + '/', str(id))

        name = "集多请您欣赏"

        bofang = name + '$' + id if id else ''

        xianlu = '花都专线' if id else ''

        videos.append({
            "vod_id": did,
            "vod_director": director,
            "vod_actor": actor,
            "vod_remarks": remarks,
            "vod_year": year,
            "vod_area": area,
            "vod_content": content,
            "vod_play_from": xianlu,
            "vod_play_url": bofang
                     })

        result['list'] = videos
        return result

    def playerContent(self, flag, id, vipFlags):
        empty = {"parse": 0, "playUrl": "", "url": "", "header": headers}
        if not str(id or '').startswith(('https://', 'http://')):
            return empty
        try:
            response = requests.get(url=id, headers=headerx, timeout=15)
            if response.status_code != 200:
                return empty
            raw = self.extract_middle_text(response.text, '"","url":"', '"', 0)
            if not raw:
                return empty
            decoded = base64.b64decode(raw).decode('utf-8')
            media = unquote(decoded)
            if not media.startswith(('https://', 'http://')):
                return empty
            return {"parse": 0, "playUrl": "", "url": media, "header": headers}
        except Exception:
            return empty

    def searchContentPage(self, key, quick, pg):
        result = {}
        videos = []

        page = max(1, int(str(pg))) if str(pg).isdigit() else 1
        keyword = quote(str(key or '').strip(), safe='')
        if not keyword or page != 1:
            return {'list': [], 'page': page, 'pagecount': 1, 'limit': 90, 'total': 0}
        url = f'{xurl}/vodsearch/-------------.html?wd={keyword}'
        detail = requests.get(url=url, headers=headerx)
        detail.encoding = "utf-8"
        res = detail.text
        doc = BeautifulSoup(res, "lxml")
        videos = self.parse_videos_from_doc(doc, xurl)

        result['list'] = videos
        result['page'] = pg
        result['pagecount'] = 1
        result['limit'] = 90
        result['total'] = len(videos)
        return result

    def searchContent(self, key, quick, pg="1"):
        return self.searchContentPage(key, quick, pg)

    def localProxy(self, params):
        if params['type'] == "m3u8":
            return self.proxyM3u8(params)
        elif params['type'] == "media":
            return self.proxyMedia(params)
        elif params['type'] == "ts":
            return self.proxyTs(params)
        return None








