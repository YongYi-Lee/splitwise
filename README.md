# 拆帳本

幾個朋友一起記帳、分帳的手機網頁。點連結、選自己的名字就能用，不用登入。

```mermaid
flowchart LR
  A[朋友的手機<br>網頁放在 GitHub Pages] -->|記帳、每 8 秒看一次| B[Apps Script 小程式]
  B --> C[(你的 Google 試算表)]
```

| 檔案 | 做什麼 |
|---|---|
| `index.html`、`app.js` | 畫面和操作 |
| `core.js` | 分帳計算、最少轉帳次數 |
| `store.js` | 和小程式溝通，手機端快取 |
| `apps-script/Code.gs` | 貼進試算表的小程式 |
| `test/` | 測試，`node --test test/*.test.js` |

## 架設

1. repo 的 Settings → Pages，Source 選 Deploy from a branch，Branch 選 `main`、`/ (root)`。
2. 用電腦打開網頁，照頁面上的步驟連接 Google 試算表。

## 要知道的事

- 連結就是鑰匙：拿到的人都能看和改那個群組。連結裡的代碼不會出現在這個 repo。
- 試算表拿來看和留底，**修改請在網頁做**，直接改試算表的欄位不會生效。
- 刪掉的帳會留在試算表，狀態是「已刪除」。
- 改了 `Code.gs` 要在 Apps Script「管理部署作業」編輯同一個部署並選新版本，網址才不會變。
- 改了 js 檔，把 `index.html` 裡的 `?v=` 加一，手機才會立刻拿到新版。
