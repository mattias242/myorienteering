module.exports = {
  default: {
    paths: ['features/**/*.feature'],
    require: ['features/support/**/*.js'],
    tags: 'not @wip',
    format: ['progress'],
  },
};
