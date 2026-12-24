---
title: Best Practices
description: Typing translation keys and hand-bound values, service design, and token recovery in ARDOR.
---

# Best Practices in ARDOR

Established patterns for typed keys, services and repositories, and token recovery. Registration pitfalls are in the [Binding keys reference](../references/binding-keys#common-pitfalls).

<div class="guide-cards">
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
