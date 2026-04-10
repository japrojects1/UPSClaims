var axios = require("axios");
var helpers = require("./_helpers");

module.exports = function(req, res) {
  var result = {
    shipstation: { configured: !!process.env.SHIPSTATION_API_KEY, connected: false },
    ups: { configured: !!(process.env.UPS_CLIENT_ID && process.env.UPS_CLIENT_SECRET), connected: false, accountNumber: process.env.UPS_ACCOUNT_NUMBER || "NOT SET" }
  };

  var p1 = axios.get("https://api.shipstation.com/v2/shipments?page_size=1", {
    headers: { "api-key": process.env.SHIPSTATION_API_KEY }
  }).then(function() {
    result.shipstation.connected = true;
  }).catch(function(e) {
    result.shipstation.error = e.response ? e.response.status : e.message;
  });

  var p2 = helpers.getUPSToken().then(function() {
    result.ups.connected = true;
  }).catch(function(e) {
    result.ups.error = e.message;
  });

  Promise.all([p1, p2]).then(function() {
    res.json(result);
  });
};
