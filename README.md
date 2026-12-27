# 交流ルームの日差し

山梨県立図書館の交流ルーム (101 / 102 / 103 / 201) の窓に、直射日光が入る時間帯を山梨県の点群データから計算する Web アプリ。

公開ページ: https://yuukis.github.io/kainokuni-demo-20261227/

    npm install
    npm run dev      # 開発サーバー
    npm test         # 計算エンジンのテスト
    npm run build
    npm run deploy   # GitHub Pages (gh-pages ブランチ) へ公開

`public/data` は生成済み。作り直す場合 (初回は約1.4GBをダウンロード):

    pip install numpy pillow
    python tools/build_data.py .cache

## 計算方法

1. 太陽の方位と高度を NOAA の式で求める (`src/sun.js`)
2. 窓面の24点から太陽へ光線を飛ばし、近傍 0.5m / 広域 1m の DSM と、70km 先までの山の稜線で遮蔽を判定する (`src/engine.js`)
3. 窓の1割以上に日が当たる時間を「日が入る」とする。席は床から1.2mの目の高さで判定する

## 仮定と限界

- 窓の位置: 102と103は MMS 点群で外壁を実測。101は外壁の一部を実測。201は図面からの推定
- 窓の高さ 3.0m と、2階の床高 (1階+5.0m) は仮定
- 晴天の直射日光のみ。ブラインド、反射光、雲は含まない
- 樹木は計測時の形のまま、光を通さないものとして扱う

## 出典

- 山梨県点群データ (山梨県、CC BY 4.0) を加工
- 地理院タイル (標高タイル) を加工
- 部屋の形: 山梨県立図書館 施設平面図
- 建物の位置と向きの基準: [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL)

## ライセンス

コードは [MIT License](LICENSE)。`public/data` のデータは対象外で、上記の出典元の利用条件 (山梨県点群データは CC BY 4.0、地理院タイルは国土地理院コンテンツ利用規約、OpenStreetMap は ODbL) に従う。
