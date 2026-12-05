<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
class CustomerProductPriceController extends Controller
{
    public function upsert(Request $request, Customer $customer, Product $product)
    {
        $data=$request->validate(['unit_price'=>['required','numeric','min:0'],'valid_from'=>['sometimes','date'],'valid_until'=>['nullable','date','after_or_equal:valid_from']]);
        $validFrom=$data['valid_from']??today()->toDateString();
        $price=DB::transaction(function() use ($customer,$product,$data,$validFrom){
            $customer->productPrices()->where('product_id',$product->id)->whereNull('valid_until')->whereDate('valid_from','<',$validFrom)->update(['valid_until'=>\Illuminate\Support\Carbon::parse($validFrom)->subDay()->toDateString()]);
            return $customer->productPrices()->updateOrCreate(
                ['product_id'=>$product->id,'valid_from'=>$validFrom],
                ['unit_price'=>$data['unit_price'],'valid_until'=>$data['valid_until']??null]
            );
        });
        return response()->json(['customer_id'=>$customer->id,'product_id'=>$product->id,'unit_price'=>$price->unit_price,'valid_from'=>$price->valid_from,'valid_until'=>$price->valid_until]);
    }
}