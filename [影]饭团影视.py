# coding = utf-8
# !/usr/bin/python

"""

作者 丢丢喵 🚓 内容均从互联网收集而来 仅供交流学习使用 版权归原创者所有 如侵犯了您的权益 请通知作者 将及时删除侵权内容
                    ====================Diudiumiao====================

"""

from Crypto.Util.Padding import unpad
from urllib.parse import unquote
from Crypto.Cipher import ARC4
from urllib.parse import quote
from base.spider import Spider
from Crypto.Cipher import AES
from bs4 import BeautifulSoup
from base64 import b64decode
import urllib.request
import urllib.parse
import binascii
import requests
import base64
import json
import time
import sys
import re
import os

sys.path.append('..')

xurl = "https://fantuansjz.com"

headerx = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 6.1; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/50.0.2661.87 Safari/537.36'
          }

pm = ''

class Spider(Spider):
    global xurl
    global headerx
    global headers

    def getName(self):
        return "首页"

    def init(self, extend):
        pass

    def isVideoFormat(self, url):
        return False

    def manualVideoCheck(self):
        return False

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

    def homeContent(self, filter):
        result = {}
        result = {"class": [{"type_id": "1", "type_name": "电影"},
                            {"type_id": "2", "type_name": "剧集"},
                            {"type_id": "3", "type_name": "综艺"},
                            {"type_id": "4", "type_name": "动漫"},
                            {"type_id": "40", "type_name": "豆瓣"}],

                  "list": [],
                  "filters": {"1": [{"key": "年代",
                                     "name": "年代",
                                     "value": [{"n": "全部", "v": ""},
                                               {"n": "2025", "v": "2025"},
                                               {"n": "2024", "v": "2024"},
                                               {"n": "2023", "v": "2023"},
                                               {"n": "2022", "v": "2022"},
                                               {"n": "2021", "v": "2021"},
                                               {"n": "2020", "v": "2020"},
                                               {"n": "2019", "v": "2019"},
                                               {"n": "2018", "v": "2018"}]}],
                              "2": [{"key": "年代",
                                     "name": "年代",
                                     "value": [{"n": "全部", "v": ""},
                                               {"n": "2025", "v": "2025"},
                                               {"n": "2024", "v": "2024"},
                                               {"n": "2023", "v": "2023"},
                                               {"n": "2022", "v": "2022"},
                                               {"n": "2021", "v": "2021"},
                                               {"n": "2020", "v": "2020"},
                                               {"n": "2019", "v": "2019"},
                                               {"n": "2018", "v": "2018"}]}],
                              "3": [{"key": "年代",
                                     "name": "年代",
                                     "value": [{"n": "全部", "v": ""},
                                               {"n": "2025", "v": "2025"},
                                               {"n": "2024", "v": "2024"},
                                               {"n": "2023", "v": "2023"},
                                               {"n": "2022", "v": "2022"},
                                               {"n": "2021", "v": "2021"},
                                               {"n": "2020", "v": "2020"},
                                               {"n": "2019", "v": "2019"},
                                               {"n": "2018", "v": "2018"}]}],
                              "4": [{"key": "年代",
                                     "name": "年代",
                                     "value": [{"n": "全部", "v": ""},
                                               {"n": "2025", "v": "2025"},
                                               {"n": "2024", "v": "2024"},
                                               {"n": "2023", "v": "2023"},
                                               {"n": "2022", "v": "2022"},
                                               {"n": "2021", "v": "2021"},
                                               {"n": "2020", "v": "2020"},
                                               {"n": "2019", "v": "2019"},
                                               {"n": "2018", "v": "2018"}]}],
                              "40": [{"key": "年代",
                                     "name": "年代",
                                     "value": [{"n": "全部", "v": ""},
                                               {"n": "2025", "v": "2025"},
                                               {"n": "2024", "v": "2024"},
                                               {"n": "2023", "v": "2023"},
                                               {"n": "2022", "v": "2022"},
                                               {"n": "2021", "v": "2021"},
                                               {"n": "2020", "v": "2020"},
                                               {"n": "2019", "v": "2019"},
                                               {"n": "2018", "v": "2018"}]}]}}

        return result

    def homeVideoContent(self):
        videos = []

        try:
            detail = requests.get(url=xurl, headers=headerx, timeout=15)
            detail.encoding = "utf-8"
            res = detail.text

            doc = BeautifulSoup(res, "lxml")

            soups = doc.find_all('ul', class_="fed-list-info")

            for soup in soups:
                vods = soup.find_all('li')

                for vod in vods:
                    names = vod.find('a', class_="fed-list-title")
                    name = names.text.strip()

                    id = names['href']

                    pics = vod.find('a', class_="fed-list-pics")
                    pic = pics['data-original']

                    if 'http' not in pic:
                        pic = xurl + pic

                    remarks = vod.find('span', class_="fed-list-remarks")
                    remark = remarks.text.strip()

                    video = {
                        "vod_id": id,
                        "vod_name": name,
                        "vod_pic": pic,
                        "vod_remarks": '▶️' + remark
                             }
                    videos.append(video)

            result = {'list': videos}
            return result
        except:
            pass

    def categoryContent(self, cid, pg, filter, ext):
        result = {}
        videos = []

        if pg:
            page = int(pg)
        else:
            page = 1

        if '年代' in ext.keys():
            NdType = ext['年代']
        else:
            NdType = ''

        if page == 1:
            url = f'{xurl}/sjvodtype/{cid}.html'

        else:
            url = f'{xurl}/sjvodshow/{cid}--------{str(page)}---{NdType}.html'

        try:
            detail = requests.get(url=url, headers=headerx, timeout=15)
            detail.encoding = "utf-8"
            res = detail.text
            doc = BeautifulSoup(res, "lxml")

            soups = doc.find_all('ul', class_="fed-list-info")

            for soup in soups:
                vods = soup.find_all('li')

                for vod in vods:
                    names = vod.find('a', class_="fed-list-title")
                    name = names.text.strip()

                    id = names['href']

                    pics = vod.find('a', class_="fed-list-pics")
                    pic = pics['data-original']

                    if 'http' not in pic:
                        pic = xurl + pic

                    remarks = vod.find('span', class_="fed-list-remarks")
                    remark = remarks.text.strip()

                    video = {
                        "vod_id": id,
                        "vod_name": name,
                        "vod_pic": pic,
                        "vod_remarks": '▶️' + remark
                            }
                    videos.append(video)

        except:
            pass
        result = {'list': videos}
        result['page'] = pg
        result['pagecount'] = 9999
        result['limit'] = 90
        result['total'] = 999999
        return result

    def detailContent(self, ids):
        global pm
        did = ids[0]
        result = {}
        videos = []

        if not str(did).startswith(('http://', 'https://')):
            did = urllib.parse.urljoin(xurl.rstrip('/') + '/', str(did))

        res = requests.get(url=did, headers=headerx, timeout=15)
        res.encoding = "utf-8"
        res = res.text


        content = '😸🎉剧情介绍📢' + self.extract_middle_text(res,'剧情介绍:','">', 0)

        director = self.extract_middle_text(res, '导演：', '</li>',1,'target=".*?">(.*?)</a>')

        actor = self.extract_middle_text(res, '主演：', '</li>',1,'target=".*?">(.*?)</a>')

        remarks = self.extract_middle_text(res, 'fed-text-white fed-text-center">', '</span>', 0)

        year = self.extract_middle_text(res, '年份：', '</li>', 1,'target=".*?">(.*?)</a>')

        area = self.extract_middle_text(res, '地区：', '</li>', 1,'target=".*?">(.*?)</a>')

        doc = BeautifulSoup(res, "lxml")

        soups = doc.find('ul', class_="fed-padding")

        soup = soups.find_all('a') if soups else []

        jishu = 0
        xian = []
        xianlu = ''
        bofang = ''
        gl = []

        for sou in soup:
            jishu = jishu + 1

            name = sou.text.strip()

            if any(item in name for item in gl):
                continue

            xian.append(jishu)

            xianlu = xianlu + name + '$$$'

        xianlu = xianlu[:-3]

        for psou in xian:
            jishu = psou - 1

            panes = doc.find_all('ul', class_="fed-tabs-btm")
            if jishu >= len(panes):
                continue
            soup = panes[jishu].find_all('a')

            for sou in soup:

                id = sou['href']

                if not str(id).startswith(('http://', 'https://')):
                    id = urllib.parse.urljoin(xurl.rstrip('/') + '/', str(id))

                name = sou.text.strip()

                bofang = bofang + name + '$' + id + '#'

            bofang = bofang[:-1] + '$$$'

        bofang = bofang[:-3]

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
        empty = {"parse": 0, "playUrl": "", "url": "", "header": headerx}
        page = str(id or '').strip()
        if not page.startswith(('https://', 'http://')):
            return empty
        if '/tp/jd.m3u8' in page:
            return {"parse": 0, "playUrl": "", "url": page, "header": headerx}
        try:
            response = requests.get(url=page, headers=headerx, timeout=15)
            if response.status_code != 200:
                return empty
            media = self.extract_middle_text(response.text, '},"url":"', '"', 0)
            if not isinstance(media, str):
                return empty
            media = media.replace('\\', '')
            if not media.startswith(('https://', 'http://')):
                return empty
            return {"parse": 0, "playUrl": "", "url": media, "header": headerx}
        except Exception:
            return empty

    def searchContentPage(self, key, quick, page):
        # 同站既有路徑，保留第一頁 / 後續頁兩種模式；不虛構總頁數。
        try:
            page = max(1, int(page or 1))
        except (TypeError, ValueError):
            page = 1
        word = str(key or '').strip()
        if not word:
            return {'list': [], 'page': page, 'pagecount': page, 'limit': 0, 'total': 0}
        keyword = quote(word, safe='')
        if page == 1:
            url = f'{xurl}/sjvodsearch/-------------.html?wd={keyword}'
        else:
            url = f'{xurl}/sjvodsearch/{keyword}----------{page}---.html'
        try:
            response = requests.get(url=url, headers=headerx, timeout=15)
            if response.status_code != 200:
                return {'list': [], 'page': page, 'pagecount': page, 'limit': 0, 'total': 0}
            response.encoding = 'utf-8'
            doc = BeautifulSoup(response.text, 'lxml')
        except Exception:
            return {'list': [], 'page': page, 'pagecount': page, 'limit': 0, 'total': 0}

        videos = []
        seen = set()
        for card in doc.find_all('dl', class_='fed-list-deta'):
            names = card.find('h3', class_='fed-part-eone')
            pic_link = card.find('a', class_='fed-list-pics')
            if names is None or pic_link is None:
                continue
            name = names.get_text(' ', strip=True)
            href = pic_link.get('href', '').strip()
            if not name or not href:
                continue
            href = href.replace('/sjvodplay/', '/sjvoddetail/').replace('-1-1', '')
            vid = urllib.parse.urljoin(xurl.rstrip('/') + '/', href)
            if vid in seen:
                continue
            seen.add(vid)
            pic = pic_link.get('data-original') or pic_link.get('data-src') or ''
            pic = urllib.parse.urljoin(xurl.rstrip('/') + '/', pic) if pic else ''
            remark_tag = card.find('span', class_='fed-list-remarks')
            remark = remark_tag.get_text(' ', strip=True) if remark_tag else ''
            videos.append({'vod_id': vid, 'vod_name': name, 'vod_pic': pic,
                           'vod_remarks': ('▶️' + remark) if remark else ''})

        # 從當頁真實頁碼連結推斷是否有後頁；缺證據就不宣稱有9999頁。
        available_pages = [page]
        for a in doc.find_all('a', href=True):
            href = a['href']
            if 'sjvodsearch' not in href:
                continue
            m = re.search(r'----------(\d+)---\.html', href)
            if m:
                available_pages.append(int(m.group(1)))
            else:
                m = re.search(r'[?&](?:page|pg)=(\d+)', href)
                if m:
                    available_pages.append(int(m.group(1)))
        pagecount = max(available_pages)
        return {'list': videos, 'page': page, 'pagecount': pagecount,
                'limit': len(videos), 'total': len(videos)}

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





