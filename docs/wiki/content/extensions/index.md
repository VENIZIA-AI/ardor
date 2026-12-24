---
title: Extensions
description: Optional extensions and transport adapters for real-time sockets, count queries, custom transports, and foreign applications.
---

# ARDOR Extensions

ARDOR includes extension packages and patterns for protocols beyond standard REST calls. Use them to connect real-time sockets, read totals from a separate count endpoint, swap HTTP for IPC or in-memory stores, or embed independent applications.

<div class="guide-cards">
<a href="./socket-client" class="guide-card">
  <h3>Socket.IO client</h3>
  <p>The IGNIS browser socket client, passed socket.io-client by your application</p>
</a>
<a href="./count-provider" class="guide-card">
  <h3>CountRestDataProvider</h3>
  <p>Reads list totals from a separate count endpoint when a backend sends no Content-Range</p>
</a>
<a href="./custom-transport" class="guide-card">
  <h3>Custom Transport</h3>
  <p>Route react-admin queries through Web Workers, IPC, or in-memory stores</p>
</a>
<a href="./foreign-applications/" class="guide-card">
  <h3>Foreign applications</h3>
  <p>Open an app built on its own inside a shell, with its CSS scoped at build time</p>
</a>
</div>
