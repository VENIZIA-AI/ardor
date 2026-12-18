import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register();

// Decorators resolve constructor parameter types through reflect-metadata; import it once, before
// any class under test is defined.
import 'reflect-metadata';

export {};
