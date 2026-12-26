# Chatterbox

A cinematic live messenger for a portfolio. Create an account, log in, and chat privately with other signed-up people.

## What it does

- Sign up with a username, email, and password. Log in with the username or email
- A chat list of real accounts, searchable by name, username, or email
- Private one-to-one conversations with typing indicators and read ticks
- Live messaging between signed-in browsers
- Accounts and chats saved on the server, so a restart keeps them
- A phone layout that switches between the chat list and the open conversation

## Run it

Run these commands from the project folder, `repos/chatterbox-live`, not from the workspace root.

```bash
cd repos/chatterbox-live
npm install
npm run dev
```

Then open [http://127.0.0.1:5173](http://127.0.0.1:5173). Create one account, then open a second browser or private window and create another account to message that person live.

For a production build:

```bash
npm run build
npm start
```

The production server listens on port `3000` unless `PORT` is set.

## Stack

- React and Vite for the interface
- Express and Socket.IO for live delivery
- Account passwords stored as salted hashes
- Accounts, sessions, and chats saved in `data/chatterbox.json`
