const base = require('./package.json').build;

module.exports = {
  ...base,
  extraResources: [
    {
      from: '../backend/dist/shalimer-backend',
      to: 'shalimer-backend',
    },
  ],
  pacman: {
    ...base.pacman,
    artifactName: '${name}-bundled-${version}.pkg.tar.zst',
  },
  appImage: {
    ...base.appImage,
    artifactName: '${productName}-bundled-${version}.AppImage',
  },
  deb: {
    ...base.deb,
    artifactName: '${name}-bundled_${version}_${arch}.deb',
  },
};
