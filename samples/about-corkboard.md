# About Corkboard

Corkboard is a real-time collaborative sticky-note board. Several people open the same board in their browsers, add notes, move them around and change their colors, and everyone sees the changes as they happen.

## How people edit at the same time

Corkboard uses Yjs, a library built on CRDTs (conflict-free replicated data types). A CRDT lets every browser keep its own copy of the board and still end up with the same result, even when two people edit the same note at the same moment. Nobody has to wait for a lock, and no edit is thrown away.

The copies stay in sync through y-websocket. Each browser keeps a WebSocket connection open to the server, and the server passes every change on to the other browsers on the same board.

## Where the data is kept

Boards are saved in MongoDB Atlas, so a board is still there after the server restarts. Corkboard uses its own database and its own database user, which can only read and write that one database. The Atlas network access list allows only the developer's own IP address, not the whole internet.

## How it is tested

Besides ordinary unit tests, Corkboard has convergence tests. They simulate several users who edit the same board, and then check that every simulated user ends up with exactly the same board. Tests never connect to the real Atlas database.

## Safety settings

The server has a rate limiter that limits how often one visitor can call it. The TRUST_PROXY setting tells the server how many proxies sit in front of it, so the limiter sees each visitor's real address. Its default is 0, which means "no proxy". A secret scanner (gitleaks) runs in CI on every push.

## Hosting

Corkboard is not hosted anywhere. Render's free plan was the only free option that supports WebSockets without a credit card, but a free service goes to sleep after 15 minutes without traffic and takes about a minute to wake up. Fly.io needs a card. The README shows a demo GIF instead.

## Known limits

Undo can bring a deleted note back without its position or color.
