# Chatterbox

A WhatsApp-style live chat website for a portfolio. Enter your name, open a private chat, and watch messages arrive in real time.

## What it does

- A chat list with search, last messages, unread counts, and timestamps
- Private one-to-one conversations with typing indicators and read ticks
- Live messaging between browser tabs
- Sample contacts so the chat list is ready to try on a first visit
- A phone layout that switches between the chat list and the open conversation

## Run it

Run these commands from the project folder, `repos/chatterbox-live`, not from the workspace root.

```bash
cd repos/chatterbox-live
npm install
npm run dev
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173). Open a second tab with another name to message a real person live.

For a production build:

```bash
npm run build
npm start
```

The production server listens on port `3000` unless `PORT` is set.

## Stack

- React and Vite for the interface
- Express and Socket.IO for live delivery
- In-memory chats, so a server restart clears the conversation
