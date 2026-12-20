---
title: Extensions
description: Optional extensions and transport adapters for real-time sockets, count queries, and custom transports.
---

# ARDOR Extensions

ARDOR provides extension packages and integration patterns to adapt applications to specialized protocols. Use these add-ons to connect persistent real-time sockets, query dedicated count endpoints, or swap the network transport for IPC and in-memory stores.

<div class="guide-cards">
<a href="./socket-client" class="guide-card">
  <h3>Socket.IO client</h3>
  <p>The IGNIS browser-pure socket client, handed socket.io-client by your application</p>
</a>
<a href="./count-provider" class="guide-card">
  <h3>CountRestDataProvider</h3>
  <p>For a backend that sends no Content-Range: reads list totals from a separate count endpoint</p>
</a>
<a href="./custom-transport" class="guide-card">
  <h3>Custom Transport</h3>
  <p>Route react-admin queries through non-HTTP transports like Web Workers, IPC, or in-memory stores</p>
</a>
<a href="./foreign-applications/" class="guide-card">
  <h3>Foreign applications</h3>
  <p>Load an app built on its own into a host through Module Federation, with its CSS scoped at build time</p>
</a>
</div>
