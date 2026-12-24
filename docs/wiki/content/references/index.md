---
title: API References
description: Technical API reference for ARDOR container classes, providers, binding keys, and React hooks.
---

# ARDOR API References

ARDOR structures ra-core applications inside an IGNIS inversion-of-control container. These pages catalog the classes, interfaces, binding keys, and hooks exported by `@venizia/ardor-kernel`, `@venizia/ardor-react`, and `@venizia/ardor-admin` (all re-exported by `@venizia/ardor`).

<div class="guide-cards">
<a href="./application" class="guide-card"><h3>Application</h3><p>Container lifecycle, config, and <code>ArdorApplication</code> (<code>ardor-kernel</code>, <code>ardor-admin</code>)</p></a>
<a href="./binding-keys" class="guide-card"><h3>Binding Keys</h3><p><code>CoreBindings</code>, <code>LocalStorageKeys</code>, and pitfalls (<code>ardor-kernel</code>)</p></a>
<a href="./data-provider" class="guide-card"><h3>Data Provider</h3><p><code>DefaultRestDataProvider</code>, <code>IDataProvider</code>, REST mapping (<code>ardor-admin</code>)</p></a>
<a href="./auth-provider" class="guide-card"><h3>Auth Provider</h3><p><code>DefaultAuthProvider</code>, <code>DefaultAuthService</code>, credentials (<code>ardor-admin</code>)</p></a>
<a href="./i18n" class="guide-card"><h3>Internationalization</h3><p><code>DefaultI18nProvider</code>, bundles, locale sync (<code>ardor-admin</code>)</p></a>
<a href="./network" class="guide-card"><h3>Network</h3><p><code>DefaultNetworkRequestService</code>, headers, 401 recovery (<code>ardor-kernel</code>)</p></a>
<a href="./permission" class="guide-card"><h3>Permission</h3><p><code>IPermissionProvider</code>, <code>RolePermissionProvider</code> (<code>ardor-kernel</code>, <code>ardor-admin</code>)</p></a>
<a href="./features" class="guide-card"><h3>Features</h3><p>Feature definitions, routes, menus, messages (<code>ardor-kernel</code>, <code>ardor-admin</code>)</p></a>
<a href="./repository" class="guide-card"><h3>Repository</h3><p><code>HTTPRepository</code> and <code>HTTPDataSource</code> (<code>/repository</code>)</p></a>
<a href="./hooks" class="guide-card"><h3>Hooks</h3><p>Container, Redux, ra-core, and UI hooks (<code>ardor-react</code>, <code>ardor-admin</code>)</p></a>
<a href="./runtime-config" class="guide-card"><h3>Runtime config</h3><p><code>RuntimeConfig.get</code> and <code>getRequired</code> (<code>ardor-kernel</code>)</p></a>
<a href="./browser-helpers" class="guide-card"><h3>Browser storage and clipboard</h3><p><code>BrowserStorage</code> and <code>BrowserClipboard</code> (<code>ardor-kernel</code>)</p></a>
<a href="./testing" class="guide-card"><h3>Testing</h3><p><code>assertArdorApplicationBoots</code> and browser fakes (<code>/testing</code>)</p></a>
<a href="./types" class="guide-card"><h3>Types</h3><p>Kernel aliases, const-class value types, path helpers (<code>ardor-kernel</code>)</p></a>
</div>
