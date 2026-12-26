# Chatterbox Live

An immersive live chat room built as a portfolio piece. Pick a name, step into a room, and watch messages, presence, and reactions move in real time.

## What it does

- Four rooms with their own tone: The Lobby, Studio Floor, After Hours, and Build Log
- Live messages over WebSockets
- Presence, typing indicators, and emoji reactions
- A cinematic join screen and a layout that collapses cleanly on phones

## Run it

Run these commands from the project folder, `repos/chatterbox-live`, not from the workspace root.

```bash
cd repos/chatterbox-live
npm install
npm run dev
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173). Open a second tab with another name to see the live conversation.

For a production build:

```bash
npm run build
npm start
```

The production server listens on port `3000` unless `PORT` is set.

## Stack

- React and Vite for the interface
- Express and Socket.IO for the live room server
- In-memory rooms, so a server restart clears the conversation
