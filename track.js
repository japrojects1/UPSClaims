var helpers = require("./_helpers");

module.exports = function(req, res) {
  var tn = req.query.tn;
  if (!tn) return res.status(400).json({ error: "tn query param required" });

  helpers.trackUPS(tn).then(function(result) {
    res.json(result);
  }).catch(function(err) {
    res.status(500).json({ error: err.message });
  });
};
