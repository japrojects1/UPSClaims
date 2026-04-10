var helpers = require("./_helpers");

module.exports = function(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  var claims = req.body && req.body.claims;
  if (!Array.isArray(claims) || claims.length === 0) {
    return res.status(400).json({ error: "Provide array of claims" });
  }

  var results = [];
  var idx = 0;

  function next() {
    if (idx >= claims.length) {
      return res.json({ total: claims.length, results: results });
    }
    var c = claims[idx];
    idx++;
    helpers.fileClaim(c).then(function(r) {
      r.trackingNumber = c.trackingNumber;
      results.push(r);
      return helpers.sleep(500).then(next);
    }).catch(function(err) {
      results.push({ trackingNumber: c.trackingNumber, success: false, error: err.message });
      return next();
    });
  }

  next();
};
