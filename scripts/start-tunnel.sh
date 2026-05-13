#!/bin/bash
echo "Connexion tunnel MQTT vers Jetson..."
ssh -L 1885:localhost:1883 hamdi@192.168.10.13 -N -f
echo "Tunnel MQTT actif!"
```




