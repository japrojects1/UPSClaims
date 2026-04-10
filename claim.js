var helpers = require("./_helpers");

module.exports = function(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  var body = req.body || {};
  var tn = body.trackingNumber;
  var ca = body.claimAmount;

  if (!tn || !ca) return res.status(400).json({ error: "trackingNumber and claimAmount required" });

  helpers.fileClaim({
    trackingNumber: tn,
    shipDate: body.shipDate,
    claimType: body.claimType || "lost",
    claimAmount: parseFloat(ca).toFixed(2),
    description: body.description || ("Lost package " + tn)
  }).then(function(result) {
    res.json(result);
  }).catch(function(err) {
    res.status(500).json({ error: err.message });
  });
};
