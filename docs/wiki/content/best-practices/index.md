---
title: Best Practices
description: Class registration, key conventions, typing translation keys and hand-bound values, service design, and token recovery in ARDOR.
---

# Best Practices in ARDOR

Established patterns for container registration, typed keys, services and repositories, and token recovery.

<div class="guide-cards">
<a href="./binding-keys" class="guide-card">
  <h3>Binding Keys and Registration</h3>
  <p>Common pitfalls when registering classes and using framework slots</p>
</a>
<a href="./module-augmentation" class="guide-card highlight">
  <h3>Module Augmentation</h3>
  <p>Type hand-bound values with BindingKey.build&lt;T&gt; and translation keys on @venizia/ardor</p>
</a>
<a href="./services" class="guide-card">
  <h3>Services and Repositories</h3>
  <p>Author services on BaseService and non-CRUD routes on HTTPRepository with @api()</p>
</a>
<a href="./auth-recovery" class="guide-card">
  <h3>No-Auth Paths and Token Recovery</h3>
  <p>Configure unauthenticated endpoints and one-refresh-one-retry 401 recovery</p>
</a>
</div>
