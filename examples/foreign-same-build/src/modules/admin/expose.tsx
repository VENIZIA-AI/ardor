import { AdminApp } from '#src/modules/admin/app';
import { AdminApplication } from '#src/modules/admin/application';
import { ForeignApplication } from '@venizia/ardor/remote';
import { ForeignReact } from '@venizia/ardor/remote/react';

export default ForeignApplication.fromArdor({
  name: 'admin',
  expose: './application',
  createApplication: () => {
    return new AdminApplication();
  },
  render: ForeignReact.render({
    component: ({ application, basePath, navigation }) => {
      return <AdminApp application={application} basePath={basePath} navigation={navigation} />;
    },
  }),
});
