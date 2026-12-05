<?php
namespace App\Http\Resources;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
class CustomerAddressResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id'=>$this->id,'label'=>$this->label,'contact_name'=>$this->contact_name,'phone'=>$this->phone,
            'address_line1'=>$this->address_line1,'address_line2'=>$this->address_line2,'landmark'=>$this->landmark,
            'area'=>$this->area,'city'=>$this->city,'district'=>$this->district,'state'=>$this->state,
            'postal_code'=>$this->postal_code,'latitude'=>$this->latitude,'longitude'=>$this->longitude,
            'is_default'=>$this->is_default,'delivery_instructions'=>$this->delivery_instructions,
        ];
    }
}