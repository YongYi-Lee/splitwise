# 拆帳本

幾個人共用一本帳的手機網頁。點連結、輸入工號就能用，不用密碼。

網址：https://yongyi-lee.github.io/splitwise/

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

- 誰能用由試算表的「成員」分頁決定：工號、名字兩欄。要停掉某人，在「停用」欄填任何字，不要刪整列，以前的帳才看得到名字。
- 沒有密碼：有連結又知道別人工號的人，可以用那個人的身分記帳。連結只傳給自己人，代碼不會出現在這個 repo。
- 「帳本」分頁拿來看和留底，**改帳請在網頁做**，直接改那一頁的欄位不會生效。
- 刪掉的帳會留在試算表，狀態是「已刪除」。
- 改了 `Code.gs` 要在 Apps Script「管理部署作業」編輯同一個部署並選新版本，網址才不會變。
- 改了 js 檔，把 `index.html` 裡的 `?v=` 加一，手機才會立刻拿到新版。
